import { connect, type ChannelModel } from "amqplib";
import { logger } from "@/lib/logger";

/** Exchange común de todos los microservicios (acuerdos comunes). */
export const EXCHANGE = "sbom-radar.events";

/** Tiempo máximo para abrir la conexión, para que un intento no se quede colgado. */
const CONNECT_TIMEOUT_MS = 10_000;

/**
 * Prepara lo que una pieza necesita en el bus (canales, colas, consumidor). Se ejecuta tras cada
 * conexión y reconexión. Los canales que cree deben escuchar su evento `error`: sin nadie que lo
 * escuche, Node detiene el proceso. Si lanza, la conexión se descarta y se vuelve a intentar.
 */
export type BusSetup = (model: ChannelModel) => Promise<void>;

export interface BusOptions {
  url: string;
  setups?: BusSetup[];
  /** Espera antes del primer reintento; después se va doblando. */
  initialDelayMs?: number;
  maxDelayMs?: number;
}

export interface Bus {
  isConnected(): boolean;
  /** Cierra la conexión y deja de reintentar. */
  close(): Promise<void>;
}

async function declareExchange(model: ChannelModel): Promise<void> {
  const channel = await model.createChannel();
  channel.on("error", () => {}); // el error llega también como rechazo de la llamada
  await channel.assertExchange(EXCHANGE, "topic", { durable: true });
  await channel.close();
}

/**
 * Conecta con RabbitMQ y se mantiene conectado. No espera a que el bus responda: con él caído
 * sigue reintentando en segundo plano, y el servicio funciona igual (RNF-10).
 */
export async function startBus({
  url,
  setups = [],
  initialDelayMs = 1_000,
  maxDelayMs = 30_000,
}: BusOptions): Promise<Bus> {
  let connected = false;

  const connection = await connect(url, {
    timeout: CONNECT_TIMEOUT_MS,
    recovery: {
      initialDelay: initialDelayMs,
      maxDelay: maxDelayMs,
      waitForConnect: false,
      async setup(model: ChannelModel) {
        await declareExchange(model);
        for (const setup of setups) await setup(model);
      },
    },
  });

  // Los mensajes de error no incluyen la URL, que lleva la contraseña.
  connection.on("connect", () => {
    connected = true;
    logger.info("Connected to the event bus");
  });
  connection.on("disconnect", (error: Error) => {
    connected = false;
    logger.warn({ reason: error.message }, "Disconnected from the event bus");
  });
  connection.on("connect-failed", (error: Error) => {
    logger.warn({ reason: error.message }, "Could not connect to the event bus");
  });
  // Obligatorio aunque haya reconexión; el motivo ya se registra al desconectar.
  connection.on("error", () => {});

  return {
    isConnected: () => connected,
    async close() {
      connected = false;
      await connection.close();
    },
  };
}
