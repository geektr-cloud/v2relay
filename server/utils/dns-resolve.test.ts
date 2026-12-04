import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dnsResolve } from "./dns-resolve";

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  fetchMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dnsResolve", () => {
  it("resolves unique domains with at most six concurrent requests", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let active = 0;
    let maximumActive = 0;
    fetchMock.mockImplementation(async () => {
      active++;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      return new Response(null, { status: 503 });
    });
    const domains = Array.from({ length: 14 }, (_, index) => `node-${index}.example.com`);

    const result = await dnsResolve([...domains, domains[0]!, "127.0.0.1"]);

    expect(fetchMock).toHaveBeenCalledTimes(domains.length);
    expect(maximumActive).toBe(6);
    expect(result.size).toBe(domains.length);
    for (const domain of domains) expect(result.get(domain)).toBe(domain);
  });

  it("cancels failed response bodies and emits only safe diagnostics", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    fetchMock.mockResolvedValue(new Response(body, { status: 503 }));

    const result = await dnsResolve(["sensitive-host.example.com"], { subscriptionId: "subscription-id" });

    expect(result.get("sensitive-host.example.com")).toBe("sensitive-host.example.com");
    expect(cancelled).toBe(true);
    expect(warn).toHaveBeenCalledWith("subscription.dns.resolve.failed", {
      subscriptionId: "subscription-id",
      category: "http-status",
      status: 503,
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("sensitive-host.example.com");
  });

  it("does not expose raw fetch errors", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error("password=super-secret"));

    await dnsResolve(["node.example.com"]);

    expect(warn).toHaveBeenCalledWith("subscription.dns.resolve.failed", { category: "resolve-failed" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("super-secret");
  });
});
