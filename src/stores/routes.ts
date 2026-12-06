import { route } from "@server/core/routes";
import { useHonoApi, useCachedCollection } from "@geektr.cloud/acrux-core";
import { client } from "@/utils/api";
import { defineStore } from "pinia";

export const useRouteStore = defineStore("routes", () =>
  useCachedCollection({
    maxAge: Infinity,
    newItem: route.newItem,
    sortFn: (a, b) => a.name.localeCompare(b.name),
    fetchFn: useHonoApi(() => client.api.routes.$get()),
    removeFn: useHonoApi((id: string) => client.api.routes[":id"].$delete({ param: { id } })),
    upsertFn: useHonoApi((json: route.Route) => client.api.routes.$put({ json })),
    upsertSchema: route.upsert.body,
  }),
);
