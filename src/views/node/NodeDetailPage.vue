<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit, LoaderCircle } from "@lucide/vue";
import { RemovalBtn, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { CodeBlock, DataItem, DataView, MultiLine, Notice, Route } from "@/components/acrux-ui/display";
import { PageDetail } from "@/components/acrux-ui/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAppConfigStore } from "@/stores/app-configs";
import { useNodeStore } from "@/stores/nodes";
import { parseClash } from "@/utils/protocols";
import { copyNodeExport, nodeExportFormatLabels, type NodeExportFormat } from "./node-export";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useRemoval, useItem } = useNodeStore();
const { update } = useFormModel(() => import("./NodeEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);
const [appConfigs] = useAppConfigStore().useAll();
const linkedAppConfig = computed(() =>
  item.value?.appConfigId ? appConfigs.value.find((config) => config.id === item.value?.appConfigId) : undefined,
);

const protocol = computed(() => (item.value ? parseClash(item.value.connInfo) : null));
const connInfoText = computed(() => (item.value ? (JSON.stringify(item.value.connInfo, null, 2) ?? "null") : ""));
const canExportClash = computed(() => Boolean(protocol.value?.toClash()));
const canExportV2Ray = computed(() => Boolean(protocol.value?.toV2Ray()));

type ExportStatus = "idle" | "pending" | "success" | "error";
const exportStatus = reactive<Record<NodeExportFormat, ExportStatus>>({
  url: "idle",
  clash: "idle",
  v2ray: "idle",
});
const exportError = ref<string | null>(null);
const exportAnnouncement = ref("");
const exportStatusText = (format: NodeExportFormat) => {
  const status = exportStatus[format];
  if (status === "pending") return "复制中…";
  if (status === "success") return "已复制";
  if (status === "error") return "复制失败";
  return "";
};
const exportAriaLabel = (format: NodeExportFormat) => {
  const status = exportStatusText(format);
  const name = item.value?.name || item.value?.id || "";
  return `${nodeExportFormatLabels[format]}${status ? ` ${status}` : ""}：复制节点 ${name}`;
};

const copyAs = async (format: NodeExportFormat) => {
  const current = protocol.value;
  if (!current || exportStatus[format] === "pending") return;

  exportStatus[format] = "pending";
  exportError.value = null;
  exportAnnouncement.value = "";
  try {
    await copyNodeExport(current, format, (value) => navigator.clipboard.writeText(value));
    exportStatus[format] = "success";
    await nextTick();
    exportAnnouncement.value = `${nodeExportFormatLabels[format]} 已复制到剪贴板。`;
  } catch {
    exportStatus[format] = "error";
    exportError.value = `${nodeExportFormatLabels[format]} 导出失败，未能生成内容或写入剪贴板。请重试，并检查浏览器剪贴板权限。`;
  }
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
      <RemovalBtn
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
              <Separator as="span" orientation="vertical" class="mx-1" />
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
            <DataItem label="节点来源">
              <Route
                v-if="item.subscription"
                :to="{ name: 'subscription-detail', params: { id: item.subscription.id } }"
                variant="raw"
              >
                {{ item.subscription.name || item.subscription.id }}
              </Route>
              <Badge v-else variant="secondary">自建节点</Badge>
            </DataItem>
            <DataItem v-if="item.subscriptionId === null" label="关联配置">
              <Route
                v-if="item.appConfigId"
                :to="{ name: 'app-config-detail', params: { id: item.appConfigId } }"
                variant="raw"
              >
                {{ linkedAppConfig?.name || item.appConfigId }}
              </Route>
              <span v-else class="text-muted-foreground">—</span>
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
              :disabled="!protocol || exportStatus.url === 'pending'"
              :aria-label="exportAriaLabel('url')"
              @click="void copyAs('url')"
            >
              <LoaderCircle v-if="exportStatus.url === 'pending'" aria-hidden="true" class="animate-spin" />
              Url
              <span v-if="exportStatusText('url')">{{ exportStatusText("url") }}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              :disabled="!canExportClash || exportStatus.clash === 'pending'"
              :aria-label="exportAriaLabel('clash')"
              @click="void copyAs('clash')"
            >
              <LoaderCircle v-if="exportStatus.clash === 'pending'" aria-hidden="true" class="animate-spin" />
              Clash
              <span v-if="exportStatusText('clash')">{{ exportStatusText("clash") }}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              :disabled="!canExportV2Ray || exportStatus.v2ray === 'pending'"
              :aria-label="exportAriaLabel('v2ray')"
              @click="void copyAs('v2ray')"
            >
              <LoaderCircle v-if="exportStatus.v2ray === 'pending'" aria-hidden="true" class="animate-spin" />
              V2Ray
              <span v-if="exportStatusText('v2ray')">{{ exportStatusText("v2ray") }}</span>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent class="grid gap-3">
          <span role="status" aria-atomic="true" class="sr-only">{{ exportAnnouncement }}</span>
          <Notice v-if="exportError" tone="error" title="节点导出失败">
            {{ exportError }}
          </Notice>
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
