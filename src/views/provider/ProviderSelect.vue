<script setup lang="ts">
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useProviderStore } from "@/stores/providers";

defineOptions({ inheritAttrs: false });

withDefaults(
  defineProps<{
    disabled?: boolean;
    id?: string;
    name?: string;
    required?: boolean;
    ariaInvalid?: boolean | "true" | "false";
    ariaDescribedby?: string;
  }>(),
  {
    disabled: false,
    id: undefined,
    name: undefined,
    required: false,
    ariaInvalid: false,
    ariaDescribedby: undefined,
  },
);
const modelValue = defineModel<string | undefined>();

const { useAll } = useProviderStore();
const [items, status] = useAll();
</script>

<template>
  <Select v-model="modelValue" :disabled="disabled || status.loading" :name="name" :required="required">
    <SelectTrigger
      :id="id"
      class="w-full"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedby"
      v-bind="$attrs"
    >
      <Skeleton v-if="status.loading" class="h-4 w-4/5" />
      <SelectValue v-else placeholder="选择提供商" />
    </SelectTrigger>
    <SelectContent>
      <SelectItem v-for="item in items" :key="item.id" :value="item.id">
        {{ item.name }}
      </SelectItem>
    </SelectContent>
  </Select>
</template>
