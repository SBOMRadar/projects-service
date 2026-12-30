import type { Channel, ChannelModel, ConsumeMessage } from "amqplib";
import type { ClientSession } from "mongodb";
import { ensureCorrelationId } from "@/lib/correlation";
import { logger } from "@/lib/logger";
import { metrics, type ConsumeResult } from "@/lib/metrics";
import { runWithCorrelationId } from "@/lib/request-context";
import { EXCHANGE, type BusSetup } from "./bus";
import { processOnce } from "./processed";

/** La cola del servicio. Todas sus copias leen de ella y se reparten los mensajes. */
export const QUEUE = "projects.events";
export const DEAD_LETTER_QUEUE = `${QUEUE}.dlq`;

/** Veces que se intenta procesar un evento antes de mandarlo a la DLQ. */
const MAX_ATTEMPTS = 5;

/** Un evento recibido: el sobre es válido, pero `data` lo decide quien lo publica. */
export interface ReceivedEvent {
  specversion: "1.0";
  id: string;
  source: string;
  type: string;
  time?: string;
  correlationid: string;
  data?: unknown;
}

/**
 * Procesa un tipo de evento. Lo que escriba en MongoDB debe usar `session`, la de la transacción
 * que lo marca como procesado: si lanza, no queda nada. Puede ejecutarse más de una vez si la
 * transacción se reintenta.
 */
export type EventHandler = (event: ReceivedEvent, session: ClientSession) => Promise<void>;

export interface ConsumerOptions {
  /** Un handler por `type`: cada uno añade un binding de ese tipo a la cola. */
  handlers: Record<string, EventHandler>;
  /** Espera tras el primer fallo. La de cada intento siguiente crece en esta misma cantidad. */
  retryDelayMs?: number;
}

export interface Consumer {
  /** Se entrega a `startBus`: declara las colas y empieza a escuchar. */
  setup: BusSetup;
  /** Deja de escuchar y espera a que acabe el evento en curso. */
  stop(): Promise<void>;
}

async function declareQueues(
  channel: Channel,
  types: string[],
  retryDelayMs: number,
): Promise<void> {
  await channel.assertQueue(DEAD_LETTER_QUEUE, {
    durable: true,
    arguments: { "x-queue-type": "quorum" },
  });
  await channel.assertQueue(QUEUE, {
    durable: true,
    arguments: {
      "x-queue-type": "quorum",
      // Lo rechazado va a la DLQ, y no sale de esta cola hasta que la DLQ lo tiene.
      "x-dead-letter-exchange": "",
      "x-dead-letter-routing-key": DEAD_LETTER_QUEUE,
      "x-dead-letter-strategy": "at-least-once",
      "x-overflow": "reject-publish",
      // El bus cuenta las entregas fallidas, así que la cuenta sobrevive a un reinicio. El límite
      // son los reintentos: el primer intento no cuenta.
      "x-delivery-limit": MAX_ATTEMPTS - 1,
      // Espera `min × fallos` antes de reintentar; mientras, entrega los siguientes.
      "x-delayed-retry-type": "failed",
      "x-delayed-retry-min": retryDelayMs,
      "x-delayed-retry-max": retryDelayMs * (MAX_ATTEMPTS - 1),
    },
  });
  for (const type of types) await channel.bindQueue(QUEUE, EXCHANGE, type);
}

/**
 * Motivo de un fallo para el log: solo el tipo y el código del error. Su mensaje puede llevar
 * datos del evento (por ejemplo, el valor de una clave duplicada en MongoDB).
 */
function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error";
  const { code } = error as { code?: unknown };
  return typeof code === "number" || typeof code === "string"
    ? `${error.name} ${code}`
    : error.name;
}

/** `null` si el mensaje no es un CloudEvent 1.0 en JSON. */
function parse(content: Buffer): ReceivedEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(content.toString());
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;

  const event = value as Record<string, unknown>;
  const present = (name: string) => typeof event[name] === "string" && event[name] !== "";
  if (event.specversion !== "1.0" || !["id", "source", "type"].every(present)) return null;

  return {
    ...(event as unknown as ReceivedEvent),
    correlationid: ensureCorrelationId(event.correlationid),
  };
}

/**
 * Consume la cola del servicio (RNF-10), de un evento en un evento, y entrega cada uno al handler
 * de su `type` con su id de correlación (RNF-14). Lo que no se puede procesar va a la DLQ.
 */
export function createConsumer({ handlers, retryDelayMs = 5_000 }: ConsumerOptions): Consumer {
  let channel: Channel | undefined;
  let consumerTag: string | undefined;
  let current: Promise<void> = Promise.resolve();

  async function handle(source: Channel, message: ConsumeMessage): Promise<void> {
    const event = parse(message.content);
    const about = { eventId: event?.id, type: event?.type, correlationId: event?.correlationid };
    let outcome: "done" | "retry" | "dead-letter" = "done";
    let result: ConsumeResult = "processed";

    // Los logs no llevan `data`: puede tener información que no debe acabar en ellos.
    if (!event || !Object.hasOwn(handlers, event.type)) {
      const reason = event ? "No handler for this event type" : "Not a valid CloudEvent";
      logger.warn({ ...about, reason }, "Event sent to the dead-letter queue");
      outcome = "dead-letter";
      result = "dead_letter";
    } else {
      try {
        await runWithCorrelationId(event.correlationid, async () => {
          const applied = await processOnce(event, (session) =>
            handlers[event.type](event, session),
          );
          if (!applied) {
            result = "repeated";
            logger.info(about, "Repeated event discarded");
          }
        });
      } catch (error) {
        const attempt = Number(message.properties.headers?.["x-delivery-count"] ?? 0) + 1;
        logger.warn(
          { ...about, reason: failureReason(error), attempt },
          attempt < MAX_ATTEMPTS
            ? "Event processing failed, it will be retried"
            : "Event sent to the dead-letter queue",
        );
        outcome = "retry"; // agotados los intentos, es el bus quien lo pasa a la DLQ
        result = attempt < MAX_ATTEMPTS ? "failed" : "dead_letter";
      }
    }

    metrics.eventsConsumed.inc({ result });

    try {
      if (outcome === "done") source.ack(message);
      // `reject` y no `nack`: desde RabbitMQ 4.3, `nack` no cuenta para el límite de entregas.
      else source.reject(message, outcome === "retry");
    } catch {
      // El canal se cerró mientras se procesaba: el bus volverá a entregar el mensaje.
    }
  }

  return {
    async setup(model: ChannelModel) {
      const opened = await model.createChannel();
      opened.on("error", (error: Error) => {
        logger.warn({ reason: error.message }, "Consumer channel failed");
      });
      await opened.prefetch(1); // no se entrega el siguiente hasta responder al anterior
      await declareQueues(opened, Object.keys(handlers), retryDelayMs);
      const consumed = await opened.consume(QUEUE, (message) => {
        if (message) current = handle(opened, message);
      });
      channel = opened;
      consumerTag = consumed.consumerTag;
    },
    async stop() {
      // Si la conexión ya se perdió, no hay nada que cancelar.
      if (consumerTag) await channel?.cancel(consumerTag).catch(() => {});
      await current;
      await channel?.close().catch(() => {});
      channel = consumerTag = undefined;
    },
  };
}
