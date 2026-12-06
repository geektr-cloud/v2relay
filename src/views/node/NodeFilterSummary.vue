<script setup lang="ts">
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { useNodeStore } from "@/stores/nodes";
import { useSubscriptionStore } from "@/stores/subscriptions";
import type { nodeFilter } from "@server/core/nodes";

type Filter = nodeFilter.Filter;

const props = withDefaults(defineProps<{ filter: Filter; depth?: number }>(), { depth: 0 });

const TYPE_LABELS: Record<Filter["type"], string> = {
  none: "空 (匹配无)",
  all: "全部 (匹配所有)",
  and: "全部满足 (AND)",
  or: "任一满足 (OR)",
  not: "取反 (NOT)",
  subscription: "订阅",
  tag: "标签",
  protocol: "协议",
  name: "名称",
  price: "最大价格",
  nodes: "指定节点",
};

const [subscriptions] = useSubscriptionStore().useAll();
const [nodes] = useNodeStore().useAll();
const subscriptionById = computed(() => new Map(subscriptions.value.map((item) => [item.id, item])));
const nodeById = computed(() => new Map(nodes.value.map((item) => [item.id, item])));

const subscriptionLabel = (id: string) => {
  const subscription = subscriptionById.value.get(id);
  return subscription?.name || subscription?.id || id;
};
const nodeLabel = (id: string) => {
  const node = nodeById.value.get(id);
  if (!node) return id;
  const subscription = node.subscription?.name || node.subscription?.id || "自建节点";
  return `${subscription} - ${node.name || node.id}`;
};
const nameConditions = computed(() => {
  if (props.filter.type !== "name") return [];
  return [
    { label: "精确匹配", value: props.filter.value.exact },
    { label: "包含", value: props.filter.value.include },
    { label: "排除", value: props.filter.value.exclude },
  ].filter((condition) => condition.value);
});
</script>

<template>
  <div class="flex flex-col gap-2 text-sm" :class="depth > 0 ? 'border-l-2 pl-3' : ''">
    <div class="flex flex-wrap items-center gap-2">
      <Badge variant="secondary">{{ TYPE_LABELS[filter.type] }}</Badge>
      <span v-if="filter.type === 'subscription'">{{ subscriptionLabel(filter.value) }}</span>
      <Badge v-else-if="filter.type === 'tag' || filter.type === 'protocol'" variant="outline">
        {{ filter.value }}
      </Badge>
      <span v-else-if="filter.type === 'price'">≤ ¥{{ filter.value.toFixed(2) }}/GiB</span>
    </div>

    <div v-if="filter.type === 'name'" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span v-for="condition in nameConditions" :key="condition.label">
        {{ condition.label }}：<span class="font-mono text-foreground">{{ condition.value }}</span>
      </span>
      <span v-if="nameConditions.length === 0">任意名称</span>
    </div>

    <div v-if="filter.type === 'nodes'" class="flex flex-wrap gap-1">
      <Badge v-for="id in filter.value" :key="id" variant="outline">{{ nodeLabel(id) }}</Badge>
      <span v-if="filter.value.length === 0" class="text-xs text-muted-foreground">未选择节点</span>
    </div>

    <NodeFilterSummary v-if="filter.type === 'not'" :filter="filter.value" :depth="depth + 1" />
    <div v-if="filter.type === 'and' || filter.type === 'or'" class="flex flex-col gap-2">
      <NodeFilterSummary v-for="(child, index) in filter.value" :key="index" :filter="child" :depth="depth + 1" />
      <span v-if="filter.value.length === 0" class="text-xs text-muted-foreground">无子规则</span>
    </div>
  </div>
</template>
