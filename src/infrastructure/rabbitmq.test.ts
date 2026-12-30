import type { StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import { connect } from "amqplib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startRabbitMq } from "./testing/rabbitmq";

let rabbit: StartedRabbitMQContainer;

beforeAll(async () => {
  rabbit = await startRabbitMq();
}, 180_000);

afterAll(async () => {
  await rabbit?.stop();
});

describe("RabbitMQ para los tests", () => {
  it("publica en un exchange topic y se lee de la cola enlazada", async () => {
    const connection = await connect(rabbit.getAmqpUrl());
    try {
      // Canal con confirmaciones: el broker avisa de que ha recibido lo publicado.
      const channel = await connection.createConfirmChannel();
      await channel.assertExchange("test.events", "topic", { durable: true });
      const { queue } = await channel.assertQueue("", { exclusive: true });
      await channel.bindQueue(queue, "test.events", "thing.created");

      channel.publish("test.events", "thing.created", Buffer.from("hello"));
      await channel.waitForConfirms();

      const message = await channel.get(queue, { noAck: true });
      expect(message && message.content.toString()).toBe("hello");
    } finally {
      await connection.close();
    }
  });
});
