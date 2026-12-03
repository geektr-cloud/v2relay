import { appConfig } from "@server/core/app-configs";
import { useHonoApi, useCachedCollection } from "@acrux/core";
import { client } from "@/utils/api";
import { defineStore } from "pinia";

export const useAppConfigStore = defineStore("app-configs", () =>
  useCachedCollection({
    maxAge: Infinity,
    newItem: appConfig.newItem,
    sortFn: (a, b) => a.name.localeCompare(b.name),
    fetchFn: useHonoApi(() => client.api["app-configs"].$get()),
    removeFn: useHonoApi((id: string) => client.api["app-configs"][":id"].$delete({ param: { id } })),
    upsertFn: useHonoApi((json: appConfig.AppConfig) =>
      client.api["app-configs"].$put({ json: appConfig.upsert.body.parse(json) }),
    ),
    upsertSchema: appConfig.upsert.body,
  }),
);
