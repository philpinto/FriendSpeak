import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/app.js";

describe("api", async () => {
  const app = await buildServer();

  afterAll(async () => {
    await app.close();
  });

  it("responds to health checks", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/health"
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, service: "camp-server", version: "0.1.0" });
  });
});
