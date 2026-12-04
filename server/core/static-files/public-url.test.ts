import { describe, expect, it } from "vitest";
import { buildStaticFilePublicUrl } from "./public-url";

describe("StaticFile public URL builder", () => {
  it.each([
    ["plain.txt", "/files/plain.txt"],
    ["geosite/foo.srs", "/files/geosite/foo.srs"],
    ["query?hash#percent% space.txt", "/files/query%3Fhash%23percent%25%20space.txt"],
    ["目录/空 格?#%.srs", "/files/%E7%9B%AE%E5%BD%95/%E7%A9%BA%20%E6%A0%BC%3F%23%25.srs"],
    ["literal%2Fslash", "/files/literal%252Fslash"],
    ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "/files/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
  ])("encodes %s by path segment", (identifier, expected) => {
    expect(buildStaticFilePublicUrl(identifier)).toBe(expected);
  });

  it("supports an absolute origin and the sha256 capability", () => {
    expect(
      buildStaticFilePublicUrl("目录/a ?#%.txt", {
        origin: "https://files.example.com",
        sha256: true,
      }),
    ).toBe("https://files.example.com/files/%E7%9B%AE%E5%BD%95/a%20%3F%23%25.txt/sha256");
  });
});
