<script setup lang="ts">
import { computed } from "vue";
import { useClipboard } from "@vueuse/core";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit } from "@lucide/vue";
import { RemovalButton, useFormModel } from "@acrux/ui/actions";
import { CopyBtn, IconBtn, VSeparator } from "@acrux/ui/base";
import { CodeBlock, DataItem, DataView, MultiLine, Route } from "@acrux/ui/display";
import { PageDetail } from "@acrux/ui/page";
import { Badge } from "@acrux/ui/ui/badge";
import { Button } from "@acrux/ui/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@acrux/ui/ui/card";
import { useNodeStore } from "@/stores/nodes";
import { parseClash } from "@/utils/protocols";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useRemoval, useItem } = useNodeStore();
const { update } = useFormModel(() => import("./NodeEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const protocol = computed(() => (item.value ? parseClash(item.value.connInfo) : null));
const connInfoText = computed(() => (item.value ? (JSON.stringify(item.value.connInfo, null, 2) ?? "null") : ""));
const canExportClash = computed(() => Boolean(protocol.value?.toClash()));
const canExportV2Ray = computed(() => Boolean(protocol.value?.toV2Ray()));

const { copy } = useClipboard();
const copyAs = async (format: "url" | "clash" | "v2ray") => {
  const current = protocol.value;
  if (!current) return;

  let value: string | undefined;
  if (format === "url") value = current.toUrl();
  if (format === "clash") {
    const clash = current.toClash();
    if (clash) {
      const { stringify } = await import("yaml");
      value = stringify(clash);
    }
  }
  if (format === "v2ray") {
    const v2ray = current.toV2Ray();
    if (v2ray) value = JSON.stringify(v2ray, null, 2);
  }
  if (value !== undefined) await copy(value);
};

const onRemoved = () => {
  void router.push({ name: "nodes" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '节点详情'"
    :back-to="{ name: 'nodes' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="节点不存在"
    empty-description="该节点可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑节点 ${item.name || item.id}`"
        :title="`编辑节点 ${item.name || item.id}`"
        @click="update(item.id)"
      />
      <RemovalButton
        v-show="item"
        :ctx="removal"
        :message="`确定删除节点 ${item?.name || item?.id}？不可恢复。`"
        :trigger-label="`删除节点 ${item?.name || item?.id}`"
        @removed="onRemoved"
      />
    </template>

    <template v-if="item">
      <Card>
        <CardHeader>
          <CardTitle class="text-base">节点信息</CardTitle>
        </CardHeader>
        <CardContent>
          <DataView>
            <DataItem label="ID">
              {{ item.id }}
              <VSeparator />
              <CopyBtn :value="item.id" label="复制节点 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name || "—" }}</DataItem>
            <DataItem label="协议">
              <Badge v-if="item.protocol" variant="secondary">{{ item.protocol }}</Badge>
              <span v-else class="text-muted-foreground">—</span>
            </DataItem>
            <DataItem label="IP">
              <span class="font-mono text-xs">{{ item.ip || "—" }}</span>
            </DataItem>
            <DataItem label="倍率">
              <Badge variant="outline">x{{ item.priceRate }}</Badge>
            </DataItem>
            <DataItem label="价格">
              <span class="tabular-nums">{{ item.price.toFixed(2) }}</span>
              <span class="ml-1 text-xs text-muted-foreground">¥/GiB</span>
            </DataItem>
            <DataItem label="标签">
              <div v-if="item.tags.length" class="flex flex-wrap gap-1">
                <Badge v-for="(tag, index) in item.tags" :key="`${tag}-${index}`" variant="outline">{{ tag }}</Badge>
              </div>
              <span v-else class="text-muted-foreground">—</span>
            </DataItem>
            <DataItem label="备注">
              <MultiLine :value="item.remark" />
            </DataItem>
            <DataItem label="所属订阅">
              <Route :to="{ name: 'subscription-detail', params: { id: item.subscriptionId } }" variant="raw">
                {{ item.subscription.name || item.subscription.id }}
              </Route>
            </DataItem>
          </DataView>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">连接信息</CardTitle>
          <CardAction>
            <Button
              variant="ghost"
              size="sm"
              :disabled="!protocol"
              :aria-label="`导出节点 ${item.name || item.id} 为 Url`"
              @click="void copyAs('url')"
            >
              Url
            </Button>
            <Button
              variant="ghost"
              size="sm"
              :disabled="!canExportClash"
              :aria-label="`导出节点 ${item.name || item.id} 为 Clash`"
              @click="void copyAs('clash')"
            >
              Clash
            </Button>
            <Button
              variant="ghost"
              size="sm"
              :disabled="!canExportV2Ray"
              :aria-label="`导出节点 ${item.name || item.id} 为 V2Ray`"
              @click="void copyAs('v2ray')"
            >
              V2Ray
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <CodeBlock
            :value="connInfoText"
            :copy-label="`复制节点 ${item.name || item.id} 的连接信息`"
            max-height="60vh"
          />
        </CardContent>
      </Card>
    </template>
  </PageDetail>
</template>
