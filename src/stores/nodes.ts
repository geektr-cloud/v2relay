import { node } from "@server/core/nodes";
import { useHonoApi, useCachedCollection } from "@acrux/core";
import { client } from "@/utils/api";
import { defineStore } from "pinia";

const resolveFn = async (item: node.Node): Promise<node.AggregatedNode> => {
  const getSub = useHonoApi((subscriptionId: string) =>
    client.api.subscriptions[":id"].$get({ param: { id: subscriptionId } }),
  );

  return { ...item, subscription: await getSub(item.subscriptionId) };
};

export const useNodeStore = defineStore("nodes", () =>
  useCachedCollection<node.Node, node.AggregatedNode>({
    maxAge: Infinity,
    newItem: node.newItem,
    fetchFn: useHonoApi(() => client.api.nodes.$get({ query: { aggregate: "true" } })),
    resolveFn,
    removeFn: useHonoApi((id: string) => client.api.nodes[":id"].$delete({ param: { id } })),
    upsertFn: useHonoApi(({ subscription, ...json }: node.AggregatedNode) => client.api.nodes.$put({ json })),
    upsertSchema: node.upsert.body,
  }),
);
