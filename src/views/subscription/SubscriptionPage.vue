<script setup lang="ts">
import { useFormModel } from "@/components/acrux-ui/actions";
import { PageEntry } from "@/components/acrux-ui/page";
import { useSubscriptionStore } from "@/stores/subscriptions";
import SubscriptionList from "./SubscriptionList.vue";

const { useAll } = useSubscriptionStore();
const { create } = useFormModel(() => import("./SubscriptionEditor.vue"));

const [items, status, refresh] = useAll();
</script>

<template>
  <PageEntry
    title="订阅条目"
    description="每条订阅关联一个提供商，urls 可为多行备用链接。"
    :loading="status.loading"
    :error="status.error"
    :items="items"
    @retry="void refresh()"
    @create="create()"
  >
    <SubscriptionList />
  </PageEntry>
</template>
