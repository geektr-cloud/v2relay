import { describe, expect, it } from "vitest";
import { provider } from "@server/core/providers/schema";
import { ruleset } from "@server/core/rulesets/schema";
import { subscription } from "@server/core/subscriptions/schema";
import { staticFile } from "@server/core/static-files/schema";

const urls = [
  ["provider", provider.shape.url],
  ["ruleset", ruleset.shape.url],
  ["subscription", subscription.shape.urls.element],
  ["static file", staticFile.shape.url],
] as const;

describe("client-safe upstream URL schemas", () => {
  it.each(urls)("%s accepts HTTP and HTTPS, including private-network upstreams", (_name, schema) => {
    expect(schema.safeParse("http://192.168.1.10:8080/rules.txt").success).toBe(true);
    expect(schema.safeParse("https://example.com/subscription?token=value").success).toBe(true);
  });

  it.each(urls)("%s rejects non-HTTP protocols", (_name, schema) => {
    for (const value of ["file:///etc/passwd", "ftp://example.com/rules.txt", "javascript:alert(1)"]) {
      expect(schema.safeParse(value).success).toBe(false);
    }
  });

  it("keeps the existing empty Provider and Ruleset URL variants", () => {
    expect(provider.shape.url.safeParse("").success).toBe(true);
    expect(ruleset.shape.url.safeParse("").success).toBe(true);
    expect(subscription.shape.urls.element.safeParse("").success).toBe(false);
  });
});
