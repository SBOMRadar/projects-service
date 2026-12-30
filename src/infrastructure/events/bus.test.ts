import type { StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import { connect, type ChannelModel } from "amqplib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startRabbitMq } from "@/infrastructure/testing/rabbitmq";
import { EXCHANGE, startBus, type Bus, type BusSetup } from "./bus";

let rabbit: StartedRabbitMQContainer;
let bus: Bus | undefined;

beforeAll(async () => {
  rabbit = await startRabbitMq();
}, 180_000);

afterEach(async () => {
  await bus?.close();
  bus = undefined;
});

afterAll(async () => {
  await rabbit?.stop();
});

/** Apaga y enciende el broker sin parar el contenedor, para que conserve su puerto. */
async function rabbitmqctl(command: "stop_app" | "start_app") {
  const { exitCode, output } = await rabbit.exec(["rabbitmqctl", command]);
  if (exitCode !== 0) throw new Error(output);
}

function start(...setups: BusSetup[]) {
  return startBus({ url: rabbit.getAmqpUrl(), setups, initialDelayMs: 100, maxDelayMs: 500 });
}

const eventually = (assertion: () => void) =>
  vi.waitFor(assertion, { timeout: 30_000, interval: 100 });

/** Falla si el exchange no existe o no es topic y durable. */
async function expectExchange() {
  const connection = await connect(rabbit.getAmqpUrl());
  try {
    const channel = await connection.createChannel();
    channel.on("error", () => {});
    await channel.checkExchange(EXCHANGE);
    await channel.assertExchange(EXCHANGE, "topic", { durable: true });
  } finally {
    await connection.close();
  }
}

describe("startBus", () => {
  it("declara el exchange común y después ejecuta los setups con la conexión", async () => {
    const setup = vi.fn(async (model: ChannelModel) => {
      const channel = await model.createChannel();
      await channel.checkExchange(EXCHANGE);
      await channel.close();
    });

    bus = await start(setup);

    await eventually(() => expect(bus?.isConnected()).toBe(true));
    expect(setup).toHaveBeenCalledTimes(1);
    await expectExchange();
  }, 60_000);

  it("arranca con el bus caído y conecta solo cuando vuelve", async () => {
    await rabbitmqctl("stop_app");
    const setup = vi.fn(async () => {});
    try {
      bus = await start(setup);

      expect(bus.isConnected()).toBe(false);
      expect(setup).not.toHaveBeenCalled();
    } finally {
      await rabbitmqctl("start_app");
    }

    await eventually(() => expect(bus?.isConnected()).toBe(true));
    expect(setup).toHaveBeenCalled();
  }, 120_000);

  it("se reconecta tras una caída y vuelve a ejecutar los setups", async () => {
    const setup = vi.fn(async () => {});
    bus = await start(setup);
    await eventually(() => expect(bus?.isConnected()).toBe(true));

    await rabbitmqctl("stop_app");
    try {
      await eventually(() => expect(bus?.isConnected()).toBe(false));
    } finally {
      await rabbitmqctl("start_app");
    }

    await eventually(() => expect(bus?.isConnected()).toBe(true));
    expect(setup).toHaveBeenCalledTimes(2);
    await expectExchange();
  }, 120_000);

  it("se puede cerrar con el bus caído y deja de intentarlo", async () => {
    await rabbitmqctl("stop_app");
    const setup = vi.fn(async () => {});
    try {
      const closing = await start(setup);
      await closing.close();
    } finally {
      await rabbitmqctl("start_app");
    }

    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(setup).not.toHaveBeenCalled();
  }, 120_000);
});
