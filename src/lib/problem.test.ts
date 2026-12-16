import { describe, expect, it } from "vitest";
import {
  MethodNotAllowedError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "./errors";
import { PROBLEM_CONTENT_TYPE, toProblemResponse } from "./problem";

const ctx = { correlationId: "corr-123", instance: "/api/v1/projects/42" };

describe("toProblemResponse", () => {
  it("devuelve 400 con los campos inválidos", async () => {
    const res = toProblemResponse(
      new ValidationError([{ field: "name", message: "Required" }]),
      ctx,
    );
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(res.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(body).toMatchObject({
      type: "about:blank",
      title: "Bad Request",
      status: 400,
      instance: ctx.instance,
      correlationId: ctx.correlationId,
      errors: [{ field: "name", message: "Required" }],
    });
  });

  it("devuelve 401 para un error de autenticación", async () => {
    const res = toProblemResponse(new UnauthenticatedError(), ctx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(res.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(body).toMatchObject({ title: "Unauthorized", status: 401 });
  });

  it("devuelve 404 para un recurso no encontrado", async () => {
    const res = toProblemResponse(new NotFoundError(), ctx);
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(body).toMatchObject({
      title: "Not Found",
      status: 404,
      correlationId: ctx.correlationId,
    });
    expect(body).not.toHaveProperty("errors");
  });

  it("devuelve 405 con la cabecera Allow", async () => {
    const res = toProblemResponse(new MethodNotAllowedError("DELETE", "GET, HEAD, OPTIONS"), ctx);
    const body = await res.json();

    expect(res.status).toBe(405);
    expect(res.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(res.headers.get("Allow")).toBe("GET, HEAD, OPTIONS");
    expect(body).toMatchObject({ title: "Method Not Allowed", status: 405 });
  });

  it("devuelve 500 genérico sin filtrar el mensaje interno", async () => {
    const res = toProblemResponse(
      new Error("connection to db at 10.0.0.5 failed: password=secret"),
      ctx,
    );
    const text = await res.text();
    const body = JSON.parse(text);

    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(body).toMatchObject({
      title: "Internal Server Error",
      status: 500,
      detail: "An unexpected error occurred.",
      correlationId: ctx.correlationId,
    });
    expect(text).not.toContain("secret");
    expect(text).not.toContain("10.0.0.5");
  });

  it("trata como 500 un valor lanzado que no es un Error", async () => {
    const res = toProblemResponse("boom", ctx);

    expect(res.status).toBe(500);
    expect((await res.json()).detail).toBe("An unexpected error occurred.");
  });
});
