<script setup lang="ts">
import { computed } from "vue";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit } from "@lucide/vue";
import { RemovalBtn, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { DataItem, DataView, Route } from "@/components/acrux-ui/display";
import { PageDetail } from "@/components/acrux-ui/page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useRouteStore } from "@/stores/routes";
import { useRulesetStore } from "@/stores/rulesets";
import { route } from "@server/core/routes";
import NodeFilter from "@/views/node/NodeFilter.vue";
import RoutePreviewCard from "./RoutePreviewCard.vue";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useItem, useRemoval } = useRouteStore();
const { update } = useFormModel(() => import("./RouteEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const [rulesets] = useRulesetStore().useAll();
const rulesetById = computed(() => new Map(rulesets.value.map((ruleset) => [ruleset.id, ruleset])));
const formatJson = (value: unknown) => JSON.stringify(value, null, 2);

const onRemoved = () => {
  void router.push({ name: "routes" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '路由详情'"
    :back-to="{ name: 'routes' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="路由不存在"
    empty-description="该路由可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑路由 ${item.name}`"
        :title="`编辑路由 ${item.name}`"
        @click="update(item.id)"
      />
      <RemovalBtn
        v-show="item"
        :ctx="removal"
        :message="`确定删除路由 ${item?.name}？不可恢复。`"
        :trigger-label="`删除路由 ${item?.name}`"
        @removed="onRemoved"
      />
    </template>

    <template v-if="item">
      <Card>
        <CardHeader>
          <CardTitle class="text-base">基本信息</CardTitle>
        </CardHeader>
        <CardContent>
          <DataView>
            <DataItem label="ID">
              {{ item.id }}
              <Separator as="span" orientation="vertical" class="mx-1" />
              <CopyBtn :value="item.id" label="复制路由 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name }}</DataItem>
            <DataItem label="显示名">
              <span v-if="item.overrideName">{{ item.overrideName }}</span>
              <span v-else class="text-muted-foreground">—</span>
            </DataItem>
            <DataItem label="出站">
              <Badge variant="secondary">{{ item.outbound }}</Badge>
            </DataItem>
            <DataItem label="规则集">
              <div v-if="item.rulesets.length" class="flex flex-wrap gap-1">
                <Route
                  v-for="rulesetId in item.rulesets"
                  :key="rulesetId"
                  :to="{ name: 'ruleset-detail', params: { id: rulesetId } }"
                  variant="outline"
                >
                  {{ rulesetById.get(rulesetId)?.name ?? rulesetId }}
                </Route>
              </div>
              <span v-else class="text-muted-foreground">—</span>
            </DataItem>
            <DataItem label="附加规则">
              <pre v-if="item.rules" class="font-mono text-xs whitespace-pre-wrap">{{ item.rules }}</pre>
              <span v-else class="text-muted-foreground">—</span>
            </DataItem>
            <DataItem v-if="item.outbound === 'PROXY'" label="代理组配置">
              <pre class="font-mono text-xs whitespace-pre-wrap">{{
                formatJson(item.config ?? route.DEFAULT_ROUTE_CONFIG)
              }}</pre>
            </DataItem>
            <DataItem v-if="item.outbound === 'PROXY'" label="负载均衡配置">
              <pre v-if="item.lb_config" class="font-mono text-xs whitespace-pre-wrap">{{
                formatJson(item.lb_config)
              }}</pre>
              <span v-else class="text-muted-foreground">—</span>
            </DataItem>
          </DataView>
        </CardContent>
      </Card>

      <Card v-if="item.outbound === 'PROXY'">
        <CardHeader>
          <CardTitle class="text-base">节点筛选</CardTitle>
        </CardHeader>
        <CardContent>
          <NodeFilter :model-value="item.filter" :editable="false" />
        </CardContent>
      </Card>

      <RoutePreviewCard v-if="item.outbound === 'PROXY'" :id="item.id" />
    </template>
  </PageDetail>
</template>
