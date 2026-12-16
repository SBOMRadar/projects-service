import { beforeEach, describe, expect, it } from "vitest";
import { metrics } from "@/lib/metrics";
import { GET } from "./route";

beforeEach(() => {
  metrics.requests.reset();
});

describe("métricas de la ruta comodín", () => {
  it("100 URLs inventadas forman una sola serie con la ruta unmatched", async () => {
    for (let i = 0; i < 100; i++) {
      await GET(new Request(`http://localhost/api/v1/inventada/${i}/x${i}`));
    }

    const { values } = await metrics.requests.get();
    expect(values).toEqual([
      { labels: { route: "unmatched", method: "GET", status: "404" }, value: 100 },
    ]);
  });
});
