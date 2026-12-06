<script setup lang="ts">
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSubscriptionStore } from "@/stores/subscriptions";

defineOptions({ inheritAttrs: false });
withDefaults(
  defineProps<{
    id?: string;
    name?: string;
    disabled?: boolean;
    required?: boolean;
    size?: "sm" | "default";
    allowManual?: boolean;
    manualValue?: string;
  }>(),
  {
    id: undefined,
    name: undefined,
    disabled: false,
    required: false,
    size: "default",
    allowManual: false,
    manualValue: "manual",
  },
);
const modelValue = defineModel<string | undefined>();

const { useAll } = useSubscriptionStore();
const [items, status] = useAll();
</script>

<template>
  <Skeleton v-if="status.loading" class="h-8 w-full" />
  <Select v-else v-model="modelValue" :name="name" :required="required" :disabled="disabled">
    <SelectTrigger :id="id" :size="size" class="w-full" v-bind="$attrs">
      <SelectValue placeholder="选择订阅" />
    </SelectTrigger>
    <SelectContent :use-portal="false">
      <SelectItem v-if="allowManual" :value="manualValue">自建节点（不属于订阅）</SelectItem>
      <SelectItem v-for="item in items" :key="item.id" :value="item.id">
        {{ item.name || item.id }}
      </SelectItem>
    </SelectContent>
  </Select>
</template>
