import type { ChannelModel, ConfirmChannel } from "amqplib";
import type { Collection } from "mongodb";
import { getDb } from "@/infrastructure/mongo";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { EXCHANGE, type BusSetup } from "./bus";
import type { CloudEvent } from "./envelope";
import { OUTBOX_COLLECTION, PENDING, type OutboxEntry } from "./outbox";

/** Los eventos publicados se borran solos pasado un día. */
const PUBLISHED_TTL_SECONDS = 24 * 60 * 60;

/** Documentos que se traen de MongoDB en cada lectura de los pendientes. */
const BATCH_SIZE = 50;

export interface RelayOptions {
  /** Espera entre el final de una vuelta y el comienzo de la siguiente. */
  intervalMs?: number;
  /** Tiempo máximo que se espera a que el bus confirme cada evento. */
  confirmTimeoutMs?: number;
}

export interface Relay {
  /** Se entrega a `startBus`: da al relay la conexión por la que publicar. */
  setup: BusSetup;
  /** Para el relay después de que acabe la vuelta en curso. */
  stop(): Promise<void>;
}

/**
 * Publica en el bus los eventos pendientes del outbox (RNF-10). Un evento solo se marca como
 * publicado cuando el bus lo confirma; si no, se queda pendiente y se reenvía, con el mismo
 * `id`, en una vuelta posterior. Uno que falla no detiene a los siguientes, así que no se
 * garantiza el orden.
 */
export function createRelay({ intervalMs = 3_000, confirmTimeoutMs = 5_000 }: RelayOptions = {}) {
  let model: ChannelModel | undefined;
  let channel: ConfirmChannel | undefined;
  let indexesReady = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let round: Promise<void> = Promise.resolve();

  async function collection(): Promise<Collection<OutboxEntry>> {
    const outbox = (await getDb()).collection<OutboxEntry>(OUTBOX_COLLECTION);
    if (!indexesReady) {
      await outbox.createIndexes([
        { key: { publishedAt: 1 }, expireAfterSeconds: PUBLISHED_TTL_SECONDS },
        // Para leer los pendientes en orden de creación.
        { key: { publishedAt: 1, createdAt: 1 } },
      ]);
      indexesReady = true;
    }
    return outbox;
  }

  /** El canal se abre cuando hace falta: un error lo cierra sin que se caiga la conexión. */
  async function openChannel(connection: ChannelModel): Promise<ConfirmChannel> {
    if (channel) return channel;
    const opened = await connection.createConfirmChannel();
    opened.on("error", () => {}); // el motivo llega también al publicar
    opened.on("close", () => {
      if (channel === opened) channel = undefined;
    });
    channel = opened;
    return opened;
  }

  function send(target: ConfirmChannel, event: CloudEvent): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("The bus did not confirm the event in time")),
        confirmTimeoutMs,
      );
      target.publish(
        EXCHANGE,
        event.type,
        Buffer.from(JSON.stringify(event)),
        {
          persistent: true,
          contentType: "application/cloudevents+json",
          messageId: event.id,
          correlationId: event.correlationid,
        },
        (error) => {
          clearTimeout(timeout);
          if (error) reject(error);
          else resolve();
        },
      );
    });
  }

  async function publishPending(): Promise<void> {
    if (!model) return; // sin conexión no tiene sentido intentarlo
    const outbox = await collection();
    const pending = outbox.find(PENDING).sort({ createdAt: 1 }).batchSize(BATCH_SIZE);

    for await (const { _id, event } of pending) {
      if (stopped || !model) return;
      let confirmed = false;
      try {
        await send(await openChannel(model), event);
        confirmed = true;
        metrics.eventsPublished.inc({ result: "ok" });
        await outbox.updateOne({ _id }, { $set: { publishedAt: new Date() } });
      } catch (error) {
        if (!confirmed) metrics.eventsPublished.inc({ result: "failed" });
        logger.warn(
          {
            eventId: event.id,
            type: event.type,
            correlationId: event.correlationid,
            reason: error instanceof Error ? error.message : String(error),
          },
          "Event not published",
        );
      }
    }
  }

  function schedule(): void {
    if (stopped) return;
    timer = setTimeout(() => {
      round = publishPending()
        .catch((error: unknown) => logger.error({ err: error }, "Outbox relay round failed"))
        .finally(schedule); // la siguiente vuelta se programa al acabar: nunca se solapan
    }, intervalMs);
  }

  schedule();

  return {
    async setup(connection) {
      model = connection;
      channel = undefined;
      connection.on("close", () => {
        if (model === connection) model = channel = undefined;
      });
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await round;
      await channel?.close().catch(() => {});
      channel = undefined;
    },
  } satisfies Relay;
}
