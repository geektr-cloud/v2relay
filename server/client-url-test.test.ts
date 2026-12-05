import { describe, expect, it } from "vitest";
import { clientUrlTest } from "./client-url-test";

type TestCf = { country?: string; city?: string; region?: string };

function request(query = "", cf?: TestCf): Request {
  const result = new Request(`https://v2relay.test/url-test${query}`);
  Object.defineProperty(result, "cf", { value: cf });
  return result;
}

describe("Client URL Test", () => {
  it("returns 204 without relevant query parameters", async () => {
    for (const query of ["", "?timestamp=123"]) {
      const response = clientUrlTest(request(query));
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
  });

  it("allows CORS preflight from any origin without evaluating feature availability", async () => {
    const response = clientUrlTest(
      new Request("https://v2relay.test/url-test?feature=ai", {
        method: "OPTIONS",
        headers: {
          Origin: "https://client.example",
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "X-Client-Probe",
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("access-control-allow-methods")).toBe("GET, HEAD, OPTIONS");
    expect(response.headers.get("access-control-allow-headers")).toBe("*");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
  });

  it("allows every supported feature and expands ai with AND semantics", () => {
    for (const query of ["?feature=anthropic", "?feature=google", "?feature=openai", "?feature=ai"]) {
      expect(clientUrlTest(request(query, { country: "US" })).status).toBe(204);
    }
    expect(clientUrlTest(request("?feature= AI, openai, anthropic ", { country: "US" })).status).toBe(204);
  });

  it("applies the common blacklist to every feature including ai", () => {
    for (const country of ["CN", "HK", "MO", "RU", "BY", "IR", "KP", "SY", "CU"]) {
      for (const feature of ["anthropic", "google", "openai", "ai"]) {
        expect(clientUrlTest(request(`?feature=${feature}`, { country })).status).toBe(403);
      }
    }
  });

  it("applies only each service's extra blacklist", () => {
    expect(clientUrlTest(request("?feature=openai", { country: "VE" })).status).toBe(403);
    expect(clientUrlTest(request("?feature=ai", { country: "VE" })).status).toBe(403);
    expect(clientUrlTest(request("?feature=anthropic,google", { country: "VE" })).status).toBe(204);

    expect(clientUrlTest(request("?feature=anthropic", { country: "AF" })).status).toBe(403);
    expect(clientUrlTest(request("?feature=ai", { country: "AF" })).status).toBe(403);
    expect(clientUrlTest(request("?feature=google,openai", { country: "AF" })).status).toBe(204);
  });

  it("fails closed when the feature country is missing or Tor", () => {
    expect(clientUrlTest(request("?feature=google")).status).toBe(403);
    expect(clientUrlTest(request("?feature=google", {})).status).toBe(403);
    expect(clientUrlTest(request("?feature=ai", { country: "T1" })).status).toBe(403);
  });

  it("matches all country, city, and region values as one case-insensitive OR group", () => {
    const cf = { country: "US", city: "San Francisco", region: "California" };
    expect(clientUrlTest(request("?country=ca, us ", cf)).status).toBe(204);
    expect(clientUrlTest(request("?country=CA&city=san francisco", cf)).status).toBe(204);
    expect(clientUrlTest(request("?country=CA&city=Seattle&region=california", cf)).status).toBe(204);
    expect(clientUrlTest(request("?country=CA&city=Seattle&region=Oregon", cf)).status).toBe(403);
    expect(clientUrlTest(request("?country=T1", { country: "T1" })).status).toBe(204);
  });

  it("treats missing geography fields as non-matches", () => {
    expect(clientUrlTest(request("?country=US&city=Seattle", { city: "Seattle" })).status).toBe(204);
    expect(clientUrlTest(request("?country=US&city=Seattle", {})).status).toBe(403);
    expect(clientUrlTest(request("?region=California")).status).toBe(403);
  });

  it("ANDs feature and geography checks without allowing country overrides", () => {
    expect(clientUrlTest(request("?feature=google&country=US", { country: "US" })).status).toBe(204);
    expect(clientUrlTest(request("?feature=google&country=CA", { country: "US" })).status).toBe(403);
    expect(clientUrlTest(request("?feature=openai&country=US", { country: "VE" })).status).toBe(403);
    expect(clientUrlTest(request("?feature=openai&country=VE", { country: "US" })).status).toBe(403);
  });

  it("rejects unknown features, repeated relevant keys, and empty value lists", async () => {
    for (const query of [
      "?feature=unknown",
      "?feature=",
      "?feature=,,,",
      "?country=,,",
      "?feature=ai&feature=openai",
      "?country=US&country=CA",
      "?city=Seattle&city=Portland",
      "?region=California&region=Oregon",
    ]) {
      const response = clientUrlTest(request(query, { country: "US" }));
      expect(response.status).toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
  });
});
