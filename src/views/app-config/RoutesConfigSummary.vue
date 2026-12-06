<script setup lang="ts">
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { useRouteStore } from "@/stores/routes";
import type { appConfig } from "@server/core/app-configs";

const props = defineProps<{ modelValue: appConfig.AppConfig["config"] | undefined }>();

const [routes] = useRouteStore().useAll();
const routeById = computed(() => new Map(routes.value.map((route) => [route.id, route])));
const routeIds = computed(() => props.modelValue?.routes ?? []);
</script>

<template>
  <div class="flex flex-col gap-2 border border-input p-3 text-sm">
    <span class="text-sm font-medium">路由</span>
    <div class="flex flex-col gap-1">
      <div
        v-for="id in routeIds"
        :key="id"
        class="flex items-center gap-2 rounded-none border border-input bg-muted/40 px-2 py-1 text-xs"
      >
        <Badge variant="outline" class="text-xs">{{ routeById.get(id)?.name || id.slice(0, 8) }}</Badge>
        <span class="text-muted-foreground">
          {{ routeById.get(id)?.outbound }}
          <template v-if="routeById.get(id)?.overrideName">[{{ routeById.get(id)?.overrideName }}]</template>
        </span>
      </div>
      <p v-if="routeIds.length === 0" class="px-2 py-1 text-xs text-muted-foreground">未选择路由</p>
    </div>
  </div>
</template>
