import { describe, expect, it } from "vitest";
import { withApi } from "@/lib/with-api";
import { findUnwrappedHandlers } from "../helpers/find-unwrapped-handlers";

describe("guardián de rutas", () => {
  it("todos los handlers de src/app/api usan withApi", () => {
    const modules = import.meta.glob<Record<string, unknown>>("/src/app/api/**/route.ts", {
      eager: true,
    });

    expect(Object.keys(modules).length).toBeGreaterThan(0);
    expect(findUnwrappedHandlers(modules)).toEqual([]);
  });

  it("detecta un handler sin withApi", () => {
    const modules = {
      "/src/app/api/v1/fake/route.ts": {
        GET: withApi(() => Response.json({})),
        POST: () => Response.json({}),
        dynamic: "force-dynamic",
      },
    };

    expect(findUnwrappedHandlers(modules)).toEqual(["/src/app/api/v1/fake/route.ts: POST"]);
  });
});
