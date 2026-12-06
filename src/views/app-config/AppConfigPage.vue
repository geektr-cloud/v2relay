<script setup lang="ts">
import { useFormModel } from "@/components/acrux-ui/actions";
import { PageEntry } from "@/components/acrux-ui/page";
import { useAppConfigStore } from "@/stores/app-configs";
import AppConfigList from "./AppConfigList.vue";

const { useAll } = useAppConfigStore();
const { create } = useFormModel(() => import("./AppConfigEditor.vue"));

const [items, status, refresh] = useAll();
</script>

<template>
  <PageEntry
    title="应用配置"
    description="管理应用配置的节点筛选、YAML 模板和路由。"
    :loading="status.loading"
    :error="status.error"
    :items="items"
    @retry="void refresh()"
    @create="create()"
  >
    <AppConfigList />
  </PageEntry>
</template>
