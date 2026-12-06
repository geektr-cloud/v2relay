<script setup lang="ts">
import { useFormModel } from "@/components/acrux-ui/actions";
import { PageEntry } from "@/components/acrux-ui/page";
import { useRouteStore } from "@/stores/routes";
import RouteList from "./RouteList.vue";

const { useAll } = useRouteStore();
const { create } = useFormModel(() => import("./RouteEditor.vue"));

const [items, status, refresh] = useAll();
</script>

<template>
  <PageEntry
    title="路由"
    description="管理路由：每条路由绑定若干规则集与节点筛选条件。"
    :loading="status.loading"
    :error="status.error"
    :items="items"
    @retry="void refresh()"
    @create="create()"
  >
    <RouteList />
  </PageEntry>
</template>
