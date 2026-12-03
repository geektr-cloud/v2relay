import { describe, expect, it } from "vitest";
import { create, node, upsert } from "./schema";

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
});
