<script setup lang="ts">
import { useTagStore } from "@/stores/tags";
import TagList from "./TagList.vue";
import { PageEntry } from "@/components/acrux-ui/page";
import { useFormModel } from "@/components/acrux-ui/actions";

const { useAll } = useTagStore();
const { create } = useFormModel(() => import("./TagEditor.vue"));

const [items, status, refresh] = useAll();
</script>

<template>
  <PageEntry
    title="标签管理"
    description="管理标签及其关键词匹配规则。"
    :loading="status.loading"
    :error="status.error"
    :items="items"
    @retry="void refresh()"
    @create="create()"
  >
    <TagList />
  </PageEntry>
</template>
