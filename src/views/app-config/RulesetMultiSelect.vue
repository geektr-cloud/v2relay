<script setup lang="ts">
import { useRulesetStore } from "@/stores/rulesets";
import { EntitySelect } from "@/components/acrux-ui/fields";
import { ruleset } from "@server/core/rulesets";

const modelValue = defineModel<string[]>({ default: () => [] });
withDefaults(defineProps<{ editable?: boolean }>(), { editable: true });

const { useAll } = useRulesetStore();
const [items, status] = useAll();

const transformFn = (r: ruleset.Ruleset) => ({
  id: r.id,
  searchText: `${r.id} ${r.name} ${r.description} ${r.url}`,
  title: r.name,
  summary: r.description || r.url,
});
</script>

<template>
  <EntitySelect
    v-model="modelValue"
    :items="items"
    :status="status"
    :transform-fn="transformFn"
    placeholder="选择规则集"
    :editable="editable"
  />
</template>
