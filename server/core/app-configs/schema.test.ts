import { describe, expect, it } from "vitest";
import { appConfig, create, upsert } from "./schema";

const routeId = "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d011";

const writePayload = {
  name: "Daily",
  overrideName: "",
  template: "",
  config: { routes: [routeId] },
  nodeFilter: { type: "none" },
  keepNoResolve: false,
};

describe("app config write schemas", () => {
  it("accepts UUID routes and strips id and apiToken from create bodies", () => {
    const parsed = create.body.parse({
      id: "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d012",
      apiToken: "client-supplied-token",
      ...writePayload,
    });

    expect(parsed).toEqual(writePayload);
    expect("apiToken" in parsed).toBe(false);
    expect("id" in parsed).toBe(false);
  });

  it("keeps a valid id but strips apiToken from upsert bodies", () => {
    const id = "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d013";
    const parsed = upsert.body.parse({ id, apiToken: "client-supplied-token", ...writePayload });

    expect(parsed).toEqual({ id, ...writePayload });
    expect("apiToken" in parsed).toBe(false);
    expect(upsert.body.safeParse({ ...writePayload, id: "not-a-uuid" }).success).toBe(false);
  });

  it("rejects non-UUID route references", () => {
    expect(create.body.safeParse({ ...writePayload, config: { routes: ["not-a-uuid"] } }).success).toBe(false);
  });

  it("normalizes legacy empty config objects to an empty routes array", () => {
    const legacy = { ...writePayload, config: {} };

    expect(create.body.parse(legacy)).toEqual({ ...writePayload, config: { routes: [] } });
    expect(upsert.body.parse(legacy)).toEqual({ ...writePayload, config: { routes: [] } });
    expect(appConfig.shape.config.parse({})).toEqual({ routes: [] });
  });
});
