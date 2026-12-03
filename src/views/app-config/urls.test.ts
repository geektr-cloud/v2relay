import { describe, expect, it } from "vitest";
import { appConfigClashImportUrl, appConfigSubscriptionUrl } from "./urls";

describe("app config URLs", () => {
  it("returns no subscription or import URL for an empty token", () => {
    const item = { name: "Daily", overrideName: "", apiToken: "" };

    expect(appConfigSubscriptionUrl("https://relay.example", "")).toBe("");
    expect(appConfigClashImportUrl("https://relay.example", item)).toBe("");
  });

  it("uses overrideName when present and falls back to name", () => {
    const fallback = appConfigClashImportUrl("https://relay.example", {
      name: "Fallback name",
      overrideName: "",
      apiToken: "token",
    });
    const overridden = appConfigClashImportUrl("https://relay.example", {
      name: "Original",
      overrideName: "Override",
      apiToken: "token",
    });

    expect(new URLSearchParams(fallback.slice(fallback.indexOf("?") + 1)).get("name")).toBe("Fallback name");
    expect(new URLSearchParams(overridden.slice(overridden.indexOf("?") + 1)).get("name")).toBe("Override");
  });

  it("URL-encodes the subscription and name and sets update-interval to 1440", () => {
    const result = appConfigClashImportUrl("https://relay.example", {
      name: "原始 名称",
      overrideName: "优选 / 香港",
      apiToken: "token/with space",
    });

    const expectedQuery = new URLSearchParams({
      url: "https://relay.example/sub/token/with space",
      name: "优选 / 香港",
      "update-interval": "1440",
    });
    expect(result).toBe(`clash://install-config?${expectedQuery.toString()}`);
    expect(result).toContain("token%2Fwith+space");
    expect(result).toContain("update-interval=1440");

    const query = new URLSearchParams(result.slice(result.indexOf("?") + 1));
    expect(query.get("url")).toBe("https://relay.example/sub/token/with space");
    expect(query.get("name")).toBe("优选 / 香港");
    expect(query.get("update-interval")).toBe("1440");
  });
});
