<script setup lang="ts">
import { useNodeStore } from "@/stores/nodes";
import { EntitySelect } from "@/components/acrux-ui/fields";
import { node } from "@server/core/nodes";

const modelValue = defineModel<string[]>({ default: () => [] });
withDefaults(defineProps<{ editable?: boolean }>(), { editable: true });

const { useAll } = useNodeStore();
const [items, status] = useAll();

const transformFn = (n: node.AggregatedNode) => {
  const subscription = n.subscription?.name || n.subscription?.id || "自建节点";
  return {
    id: n.id,
    searchText: `${subscription} ${n.name} ${n.ip} ${n.protocol} ${n.remark} ${n.tags.join(" ")}`,
    title: `${subscription} - ${n.name}`,
    summary: `${n.protocol} ${n.remark}`,
  };
};
</script>

<template>
  <EntitySelect
    v-model="modelValue"
    :items="items"
    :status="status"
    :transform-fn="transformFn"
    placeholder="选择节点"
    :editable="editable"
  />
</template>
