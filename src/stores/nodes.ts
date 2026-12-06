import { node } from "@server/core/nodes";
import { useHonoApi, useCachedCollection } from "@geektr.cloud/acrux-core";
import { client } from "@/utils/api";
import { defineStore } from "pinia";
import { useAllTagsStore } from "@/stores/tags";

const resolveFn = async (item: node.Node): Promise<node.AggregatedNode> => {
  const getSub = useHonoApi((subscriptionId: string) =>
    client.api.subscriptions[":id"].$get({ param: { id: subscriptionId } }),
  );

  if (item.subscriptionId === null) return { ...item, subscription: null };
  return { ...item, subscription: await getSub(item.subscriptionId) };
};

export const useNodeStore = defineStore("nodes", () => {
  const allTags = useAllTagsStore();
  // Hono JSONParsed widens recursive JSON on the client; validate the shared DTO at that boundary.
  const parseNode = (value: unknown) => node.node.parse(value);
  const parseAggregatedNodes = (value: unknown) => node.aggregatedNode.array().parse(value);
  const fetchAll = useHonoApi(() => client.api.nodes.$get(), parseAggregatedNodes);
  const remove = useHonoApi((id: string) => client.api.nodes[":id"].$delete({ param: { id } }), parseNode);
  const upsert = useHonoApi(
    ({ subscription, ...json }: node.AggregatedNode) => client.api.nodes.$put({ json }),
    parseNode,
  );

  const refreshAllTags = async () => {
    try {
      await allTags.load(true);
    } catch {
      // Tag refreshes are derived state and must not reverse a successful Node mutation.
    }
  };

  return useCachedCollection<node.Node, node.AggregatedNode>({
    maxAge: Infinity,
    newItem: node.newItem,
    fetchFn: fetchAll,
    resolveFn,
    removeFn: async (id: string) => {
      const item = await remove(id);
      await refreshAllTags();
      return item;
    },
    upsertFn: async (item: node.AggregatedNode) => {
      const result = await upsert(item);
      await refreshAllTags();
      return result;
    },
    upsertSchema: node.upsert.body,
  });
});
