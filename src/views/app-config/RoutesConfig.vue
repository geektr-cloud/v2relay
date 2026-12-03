<script setup lang="ts">
import { computed } from "vue";
import type { appConfig } from "@server/core/app-configs";
import RouteRefList from "@/views/route/RouteRefList.vue";

type RoutesData = appConfig.AppConfig["config"];

const props = withDefaults(defineProps<{ modelValue: RoutesData | undefined; editable?: boolean }>(), {
  editable: true,
});
const emit = defineEmits<{ "update:modelValue": [value: RoutesData] }>();

const routes = computed<string[]>({
  get: () => props.modelValue?.routes ?? [],
  set: (value) => emit("update:modelValue", { routes: value }),
});
</script>

<template>
  <div class="flex flex-col gap-2 border border-input p-3 text-sm">
    <span class="text-sm font-medium">路由</span>
    <RouteRefList v-model="routes" :editable="editable" />
  </div>
</template>
