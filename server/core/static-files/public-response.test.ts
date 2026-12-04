import { describe, expect, it } from "vitest";
import { createPublicStaticFileBodyResponse } from "./public-response";

describe("public StaticFile body response", () => {
  it.each([
    {
      label: "active HTML",
      body: "<!doctype html><script>globalThis.compromised = true</script>",
      contentType: "text/html; charset=utf-8",
    },
    {
      label: "normal file",
      body: "geosite data\n",
      contentType: "application/octet-stream",
    },
  ])("downloads $label without changing representation metadata", async ({ body, contentType }) => {
    const original = new Response(body, {
      headers: {
        "content-type": contentType,
        "content-length": String(new TextEncoder().encode(body).byteLength),
        etag: '"cached-etag"',
        "cache-control": "public, max-age=60",
      },
    });

    const response = createPublicStaticFileBodyResponse(original);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(body);
    expect(response.headers.get("content-type")).toBe(contentType);
    expect(response.headers.get("content-length")).toBe(String(new TextEncoder().encode(body).byteLength));
    expect(response.headers.get("etag")).toBe('"cached-etag"');
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    expect(response.headers.get("content-disposition")).toBe("attachment");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
  });
});
