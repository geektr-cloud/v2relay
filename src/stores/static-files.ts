import { staticFile } from "@server/core/static-files";
import { useHonoApi, useCachedCollection } from "@geektr.cloud/acrux-core";
import { client } from "@/utils/api";
import { defineStore } from "pinia";

export const useStaticFileStore = defineStore("static-files", () =>
  useCachedCollection({
    maxAge: Infinity,
    newItem: staticFile.newItem,
    fetchFn: useHonoApi(() => client.api["static-files"].$get()),
    removeFn: useHonoApi((id: string) => client.api["static-files"][":id"].$delete({ param: { id } })),
    upsertFn: useHonoApi((json: staticFile.StaticFile) => client.api["static-files"].$put({ json })),
    upsertSchema: staticFile.upsert.body,
  }),
);
