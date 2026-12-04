import { describe, expect, it } from "vitest";
import { aggregatedNode, create, node, upsert } from "./schema";

const subscriptionId = "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d001";
const nodeId = "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d002";

const writePayload = {
  subscriptionId,
  name: "Node",
  protocol: "vless",
  remark: "",
  ip: "192.0.2.1",
  priceRate: 1,
  price: 0,
  tags: [],
  connInfo: { server: "192.0.2.1", nested: [1, true, null] },
};

const legacySubscription = {
  id: "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d003",
  providerId: "018f4f48-9c3c-7a5f-b3f2-2c8a6fd3d004",
  name: "Legacy subscription",
  remark: "",
  urls: [],
  enabled: true,
  price: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("node read schemas", () => {
  it.each(["", "legacy.example.com"])("accepts legacy D1 values including ip %j", (legacyIp) => {
    const legacyNode = {
      id: nodeId,
      ...writePayload,
      name: `  ${"N".repeat(65)}  `,
      protocol: "p".repeat(33),
      remark: ` ${"r".repeat(513)} `,
      ip: legacyIp,
    };

    expect(node.parse(legacyNode)).toEqual(legacyNode);
    expect(aggregatedNode.parse({ ...legacyNode, subscription: legacySubscription })).toEqual({
      ...legacyNode,
      subscription: legacySubscription,
    });
  });
});

describe("node write schemas", () => {
  it("accepts arbitrary JSON connInfo", () => {
    expect(create.body.parse(writePayload)).toEqual(writePayload);
    expect(upsert.body.parse({ id: nodeId, ...writePayload })).toEqual({ id: nodeId, ...writePayload });
    expect(node.parse({ id: nodeId, ...writePayload }).connInfo).toEqual(writePayload.connInfo);
  });

  it("rejects non-JSON connInfo values", () => {
    expect(create.body.safeParse({ ...writePayload, connInfo: undefined }).success).toBe(false);
    expect(create.body.safeParse({ ...writePayload, connInfo: () => true }).success).toBe(false);
  });

  it.each([
    ["name", "N".repeat(65)],
    ["protocol", "p".repeat(33)],
    ["remark", "r".repeat(513)],
    ["ip", ""],
    ["ip", "legacy.example.com"],
  ])("rejects invalid %s writes", (field, value) => {
    const payload = { ...writePayload, [field]: value };
    expect(create.body.safeParse(payload).success).toBe(false);
    expect(upsert.body.safeParse(payload).success).toBe(false);
  });
});
