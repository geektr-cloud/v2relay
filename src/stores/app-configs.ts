import { appConfig } from "@server/core/app-configs";
import { useHonoApi, useCachedCollection } from "@geektr.cloud/acrux-core";
import { client } from "@/utils/api";
import { defineStore } from "pinia";
import { useNodeStore } from "@/stores/nodes";

export const useAppConfigStore = defineStore("app-configs", () => {
  const remove = useHonoApi((id: string) => client.api["app-configs"][":id"].$delete({ param: { id } }));

  return useCachedCollection({
    maxAge: Infinity,
    newItem: appConfig.newItem,
    sortFn: (a, b) => a.name.localeCompare(b.name),
    fetchFn: useHonoApi(() => client.api["app-configs"].$get()),
    removeFn: async (id: string) => {
      const result = await remove(id);
      try {
        const [, , refreshNodes] = useNodeStore().useAll();
        await refreshNodes();
      } catch {
        // D1 has already cleared the foreign keys; do not reverse a successful delete
        // merely because the client's derived Node collection could not refresh.
      }
      return result;
    },
    upsertFn: useHonoApi((json: appConfig.AppConfig) =>
      client.api["app-configs"].$put({ json: appConfig.upsert.body.parse(json) }),
    ),
    upsertSchema: appConfig.upsert.body,
  });
});
