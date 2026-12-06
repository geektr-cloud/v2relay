<script setup lang="ts">
import { watch } from "vue";
import { RefreshCw } from "@lucide/vue";
import { useAsyncState, useHonoApi } from "@geektr.cloud/acrux-core";
import { IconBtn } from "@/components/acrux-ui/base";
import { Notice, Route } from "@/components/acrux-ui/display";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { client } from "@/utils/api";

const props = defineProps<{ id: string }>();

const preview = useHonoApi((routeId: string) => client.api.routes[":id"].preview.$get({ param: { id: routeId } }));
type PreviewMatches = Awaited<ReturnType<typeof preview>>;

const [matches, status, reload] = useAsyncState<PreviewMatches>(() => preview(props.id), [], { throwError: false });

watch(
  () => props.id,
  (value) => value && void reload(),
  { immediate: true },
);

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "未知错误");
</script>

<template>
  <Card>
    <CardHeader>
      <CardTitle class="text-base">筛选结果</CardTitle>
      <CardAction>
        <IconBtn
          variant="secondary"
          :disabled="status.loading"
          aria-label="刷新筛选结果"
          title="刷新筛选结果"
          @click="void reload()"
        >
          <RefreshCw aria-hidden="true" :class="status.loading ? 'animate-spin' : ''" />
        </IconBtn>
      </CardAction>
    </CardHeader>
    <CardContent>
      <p v-if="status.loading" class="text-sm text-muted-foreground" role="status">加载中...</p>
      <Notice v-else-if="status.error" tone="error" title="加载筛选结果失败">
        {{ errorMessage(status.error) }}
      </Notice>
      <template v-else>
        <p class="mb-2 text-sm text-muted-foreground">共 {{ matches.length }} 个节点匹配</p>
        <div v-if="matches.length" class="flex flex-wrap gap-1">
          <Route
            v-for="node in matches"
            :key="node.id"
            :to="{ name: 'node-detail', params: { id: node.id } }"
            class="no-underline"
          >
            <Badge variant="outline">{{ node.name || node.id }}</Badge>
          </Route>
        </div>
        <p v-else class="text-sm text-muted-foreground">无匹配节点</p>
      </template>
    </CardContent>
  </Card>
</template>
