import { logger } from "@/lib/logger";
import { startBus } from "./bus";
import { createConsumer, type EventHandler } from "./consumer";
import { eventHandlers } from "./handlers";
import { createRelay } from "./relay";

export interface Events {
  isConnected(): boolean;
  /** Para el consumidor y el relay, dejando que acabe lo que estén haciendo, y cierra el bus. */
  stop(): Promise<void>;
}

export interface EventsOptions {
  url?: string;
  handlers?: Record<string, EventHandler>;
}

function isAmqpUrl(url: string): boolean {
  return URL.canParse(url) && ["amqp:", "amqps:"].includes(new URL(url).protocol);
}

/**
 * Arranca el relay y el consumidor sobre una misma conexión. No espera a que el bus responda:
 * sin él, la API tiene que seguir atendiendo.
 */
export async function startEvents({
  url = process.env.RABBITMQ_URL,
  handlers = eventHandlers,
}: EventsOptions = {}): Promise<Events | undefined> {
  if (!url) {
    logger.warn("RABBITMQ_URL is not set: events are not published or consumed");
    return undefined;
  }

  // `amqplib` no rechaza una URL mal escrita: la reintentaría sin fin.
  if (!isAmqpUrl(url)) {
    // Sin mostrarla: lleva la contraseña.
    logger.warn("RABBITMQ_URL is not valid: events are not published or consumed");
    return undefined;
  }

  const relay = createRelay();
  const consumer = createConsumer({ handlers });
  const bus = await startBus({ url, setups: [relay.setup, consumer.setup] });
  return {
    isConnected: () => bus.isConnected(),
    async stop() {
      await consumer.stop();
      await relay.stop();
      await bus.close();
    },
  };
}
