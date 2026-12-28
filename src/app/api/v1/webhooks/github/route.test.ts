import { createHmac } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import { POST } from "./route";

const SECRET = "test-secret";
const savedEnv = { ...process.env };
const info = vi.fn();

const sign = (body: string) => `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
const deliver = (body: string, signature: string | null = sign(body)) =>
  POST(
    new Request("http://localhost/api/v1/webhooks/github", {
      method: "POST",
      headers: {
        "X-GitHub-Event": "release",
        "X-GitHub-Delivery": "delivery-1",
        ...(signature === null ? {} : { "X-Hub-Signature-256": signature }),
      },
      body,
    }),
  );

const BODY = JSON.stringify({
  action: "published",
  repository: { full_name: "SBOMRadar/demo-repository" },
  sender: { email: "someone@example.com" },
});

beforeEach(() => {
  process.env.GITHUB_WEBHOOK_SECRET = SECRET;
  info.mockClear();
  vi.spyOn(logger, "child").mockReturnValue({ info, debug: vi.fn(), error: vi.fn() } as never);
});

afterAll(() => {
  process.env = savedEnv;
  vi.restoreAllMocks();
});

describe("POST /api/v1/webhooks/github", () => {
  it("responde 202 a un aviso firmado, sin exigir token", async () => {
    const res = await deliver(BODY);

    expect(res.status).toBe(202);
  });

  it("registra solo el evento, la entrega, la acción y el repositorio", async () => {
    await deliver(BODY);

    expect(info).toHaveBeenCalledExactlyOnceWith(
      {
        event: "release",
        deliveryId: "delivery-1",
        action: "published",
        repository: "SBOMRadar/demo-repository",
      },
      "GitHub webhook received",
    );
  });

  it("acepta un aviso sin acción ni repositorio", async () => {
    expect((await deliver("{}")).status).toBe(202);
  });

  it.each([
    ["falta", null],
    ["no coincide", sign("otro cuerpo")],
  ])("responde 401 si la firma %s, y no registra el aviso", async (_case, signature) => {
    const res = await deliver(BODY, signature);

    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(info).not.toHaveBeenCalled();
  });

  it("responde 400 si el cuerpo firmado no es JSON", async () => {
    expect((await deliver("payload=1")).status).toBe(400);
  });

  it("responde 413 si el cuerpo supera los 25 MB", async () => {
    const res = await deliver(" ".repeat(25 * 1024 * 1024 + 1), "sha256=no-llega-a-comprobarse");

    expect(res.status).toBe(413);
    expect(info).not.toHaveBeenCalled();
  });

  it("responde 500 sin nombrar la variable si falta el secreto", async () => {
    delete process.env.GITHUB_WEBHOOK_SECRET;

    const res = await deliver(BODY);

    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("GITHUB_WEBHOOK_SECRET");
  });
});
