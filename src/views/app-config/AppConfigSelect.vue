<script setup lang="ts">
import { computed } from "vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppConfigStore } from "@/stores/app-configs";

defineOptions({ inheritAttrs: false });
withDefaults(
  defineProps<{
    id?: string;
    name?: string;
    disabled?: boolean;
    size?: "sm" | "default";
  }>(),
  { id: undefined, name: undefined, disabled: false, size: "default" },
);

const NONE = "__none__";
const modelValue = defineModel<string | null>({ default: null });
const selection = computed({
  get: () => modelValue.value ?? NONE,
  set: (value: string) => {
    modelValue.value = value === NONE ? null : value;
  },
});

const { useAll } = useAppConfigStore();
const [items, status] = useAll();
</script>

<template>
  <Skeleton v-if="status.loading" class="h-8 w-full" />
  <Select v-else v-model="selection" :name="name" :disabled="disabled">
    <SelectTrigger :id="id" :size="size" class="w-full" v-bind="$attrs">
      <SelectValue placeholder="不关联配置" />
    </SelectTrigger>
    <SelectContent :use-portal="false">
      <SelectItem :value="NONE">不关联配置</SelectItem>
      <SelectItem v-for="item in items" :key="item.id" :value="item.id">
        {{ item.name || item.id }}
      </SelectItem>
    </SelectContent>
  </Select>
</template>
