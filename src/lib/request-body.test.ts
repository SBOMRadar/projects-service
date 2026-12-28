import { describe, expect, it, vi } from "vitest";
import { PayloadTooLargeError } from "./errors";
import { readBody } from "./request-body";

const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("http://localhost/", {
    method: "POST",
    body,
    headers,
    duplex: "half",
  } as RequestInit);

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("readBody", () => {
  it("devuelve el cuerpo que no supera el límite", async () => {
    expect(text(await readBody(post("12345"), 5))).toBe("12345");
  });

  it("devuelve un cuerpo vacío si la petición no lo lleva", async () => {
    expect(await readBody(post(null), 5)).toHaveLength(0);
  });

  it("rechaza por Content-Length sin llegar a leer", async () => {
    const request = post("1", { "Content-Length": "6" });

    await expect(readBody(request, 5)).rejects.toThrow(PayloadTooLargeError);
    expect(request.bodyUsed).toBe(false);
  });

  it("corta la lectura de un cuerpo sin Content-Length que supera el límite", async () => {
    const cancel = vi.fn();
    // Un cuerpo que no termina nunca: solo se sale si se deja de leer.
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(4)),
      cancel,
    });

    await expect(readBody(post(endless), 5)).rejects.toThrow(PayloadTooLargeError);
    expect(cancel).toHaveBeenCalled();
  });
});
