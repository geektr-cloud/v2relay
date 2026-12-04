import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { baselineSecurity, baselineSecurityHeaders } from "./security";

const app = new Hono()
  .use("*", baselineSecurity)
  .get("/api/example", (c) => c.json({ ok: true }))
  .get(
    "/files/example",
    () =>
      new Response("download", {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-disposition": "attachment",
          "content-security-policy": "sandbox; default-src 'none'",
          etag: '"file-etag"',
          "cache-control": "public, max-age=60",
        },
      }),
  )
  .get(
    "/sub/example",
    () =>
      new Response(null, {
        status: 304,
        headers: { etag: '"subscription-etag"', "profile-update-interval": "24" },
      }),
  );

describe("Worker baseline security headers", () => {
  it("adds the baseline to dynamic API responses", async () => {
    const response = await app.request("/api/example");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    for (const [name, value] of Object.entries(baselineSecurityHeaders)) {
      expect(response.headers.get(name)).toBe(value);
    }
  });

  it("preserves a route-specific CSP and representation validators", async () => {
    const response = await app.request("/files/example");

    expect(response.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(response.headers.get("content-disposition")).toBe("attachment");
    expect(response.headers.get("etag")).toBe('"file-etag"');
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("strict-transport-security")).toBe("max-age=300");
  });

  it("keeps subscription 304 validators while adding baseline headers", async () => {
    const response = await app.request("/sub/example");

    expect(response.status).toBe(304);
    expect(await response.text()).toBe("");
    expect(response.headers.get("etag")).toBe('"subscription-etag"');
    expect(response.headers.get("profile-update-interval")).toBe("24");
    expect(response.headers.get("content-security-policy")).toBe(baselineSecurityHeaders["content-security-policy"]);
  });

  it("keeps HEAD bodyless with the same security headers", async () => {
    const response = await app.request("/files/example", { method: "HEAD" });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(response.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(response.headers.get("content-disposition")).toBe("attachment");
  });
});
