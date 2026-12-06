import { ref } from "vue";
import { defineStore } from "pinia";
import { tag } from "@server/core/tags";
import { useHonoApi, useCachedCollection } from "@geektr.cloud/acrux-core";
import { client } from "@/utils/api";

/**
 * Union of Tag table names + every distinct value in Node.tags JSON column.
 * Use for free-form tag selection UIs (NodeFilter, etc) instead of loading
 * the full node list just to extract tag strings.
 */
export const useAllTagsStore = defineStore("all-tags", () => {
  const tags = ref<string[]>([]);
  const loading = ref(false);
  const error = ref<unknown>(null);
  const loaded = ref(false);
  const fetchAll = useHonoApi(() => client.api.tags.all.$get());

  async function load(force = false) {
    if (loading.value) return;
    if (loaded.value && !force) return;
    loading.value = true;
    error.value = null;
    try {
      tags.value = await fetchAll();
      loaded.value = true;
    } catch (e) {
      error.value = e;
    } finally {
      loading.value = false;
    }
  }

  function ensure() {
    if (!loaded.value && !loading.value) void load();
  }

  return { tags, loading, error, loaded, load, ensure };
});

export const useTagStore = defineStore("tags", () => {
  const allTags = useAllTagsStore();
  const remove = useHonoApi((id: string) => client.api.tags[":id"].$delete({ param: { id } }));
  const upsert = useHonoApi((json: tag.Tag) => client.api.tags.$put({ json }));

  return useCachedCollection({
    maxAge: Infinity,
    newItem: tag.newItem,
    fetchFn: useHonoApi(() => client.api.tags.$get()),
    removeFn: async (id: string) => {
      const item = await remove(id);
      await allTags.load(true);
      return item;
    },
    upsertFn: async (json: tag.Tag) => {
      const item = await upsert(json);
      await allTags.load(true);
      return item;
    },
    upsertSchema: tag.upsert.body,
  });
});
