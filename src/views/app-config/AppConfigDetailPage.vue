<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit, RefreshCw } from "@lucide/vue";
import { useAsyncState, useHonoApi } from "@geektr.cloud/acrux-core";
import { ConfirmPopover, RemovalBtn, useFormModel, type ConfirmAction } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { CodeBlock, CopyTag, DataItem, DataView, Notice, QrBtn, Route } from "@/components/acrux-ui/display";
import { PageDetail } from "@/components/acrux-ui/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { client, throwIfUnauthorized } from "@/utils/api";
import { useAppConfigStore } from "@/stores/app-configs";
import { useNodeStore } from "@/stores/nodes";
import NodeFilterSummary from "@/views/node/NodeFilterSummary.vue";
import RoutesConfigSummary from "./RoutesConfigSummary.vue";
import { appConfigClashImportUrl, appConfigSubscriptionUrl } from "./urls";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useItem, useRemoval } = useAppConfigStore();
const { update } = useFormModel(() => import("./AppConfigEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);
const [nodes, nodeStatus, reloadNodes] = useNodeStore().useAll();
const associatedNodes = computed(() => nodes.value.filter((node) => node.appConfigId === item.value?.id));

const subUrl = computed(() => (item.value ? appConfigSubscriptionUrl(location.origin, item.value.apiToken) : ""));
const importUrl = computed(() => (item.value ? appConfigClashImportUrl(location.origin, item.value) : ""));

const rotateToken = useHonoApi((appConfigId: string) =>
  client.api["app-configs"][":id"]["rotate-api-token"].$post({ param: { id: appConfigId } }),
);
const [, rotateStatus, rotate] = useAsyncState<void>(
  async () => {
    const current = item.value;
    if (!current) throw new Error("配置不存在");
    await rotateToken(current.id);
    await reload();
  },
  undefined,
  { throwError: false },
);
const rotateAction: ConfirmAction = [rotateStatus, rotate];

const renderedVisible = ref(false);
const renderedContentId = `${useId()}-rendered-content`;

const fetchRendered = async (): Promise<string> => {
  const currentId = item.value?.id;
  if (!currentId) return "";
  const response = await fetch(`/api/app-configs/${encodeURIComponent(currentId)}/sub`);
  await throwIfUnauthorized(response);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text ? `HTTP ${response.status}: ${text}` : `HTTP ${response.status}`);
  }
  return response.text();
};

const [rendered, renderedStatus, reloadRendered] = useAsyncState(fetchRendered, "", {
  throwError: false,
  resetOnExecute: false,
});

const toggleRendered = async () => {
  if (renderedVisible.value) {
    renderedVisible.value = false;
    return;
  }
  renderedVisible.value = true;
  if (!rendered.value && !renderedStatus.error) await reloadRendered();
};

watch(item, () => {
  rendered.value = "";
  renderedStatus.error = undefined;
  renderedVisible.value = false;
});

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "未知错误");
const onRemoved = () => {
  void router.push({ name: "app-configs" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '应用配置详情'"
    :back-to="{ name: 'app-configs' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="应用配置不存在"
    empty-description="该配置可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑配置 ${item.name}`"
        :title="`编辑配置 ${item.name}`"
        @click="update(item.id)"
      />
      <RemovalBtn
        v-show="item"
        :ctx="removal"
        :message="`确定删除配置 ${item?.name}？不可恢复。`"
        :trigger-label="`删除配置 ${item?.name}`"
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
              <CopyBtn :value="item.id" label="复制配置 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name }}</DataItem>
            <DataItem v-if="item.overrideName" label="展示名称">{{ item.overrideName }}</DataItem>
            <DataItem label="保留 no-resolve">{{ item.keepNoResolve ? "是" : "否" }}</DataItem>
            <DataItem label="订阅 Token">
              <CopyTag v-if="item.apiToken" :value="item.apiToken" copy-label="复制订阅 Token" />
              <span v-else class="text-muted-foreground text-xs">未生成，点击轮换</span>
              <Separator as="span" orientation="vertical" class="mx-1" />
              <ConfirmPopover
                message="轮换后旧订阅链接立即失效，确认轮换？"
                :ctx="rotateAction"
                confirm-label="确认轮换订阅 Token"
                cancel-label="取消轮换"
                side="bottom"
                align="end"
              >
                <template #trigger>
                  <IconBtn
                    size="icon-xs"
                    :disabled="rotateStatus.loading"
                    aria-label="轮换订阅 Token"
                    title="轮换订阅 Token"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      class="size-3.5 shrink-0"
                      :class="rotateStatus.loading ? 'animate-spin' : ''"
                    />
                  </IconBtn>
                </template>
              </ConfirmPopover>
            </DataItem>
            <DataItem label="订阅链接">
              <CopyTag v-if="subUrl" :value="subUrl" copy-label="复制订阅链接" />
              <span v-else class="text-muted-foreground text-xs">需先轮换生成订阅 Token</span>
              <template v-if="subUrl">
                <Separator as="span" orientation="vertical" class="mx-1" />
                <QrBtn :value="subUrl" small label="查看订阅链接二维码" modal-title="订阅链接" />
              </template>
            </DataItem>
            <DataItem v-if="importUrl" label="导入订阅链接">
              <div class="max-w-[40ch]">
                <CopyTag :value="importUrl" copy-label="复制 Clash 导入链接" />
              </div>
              <Separator as="span" orientation="vertical" class="mx-1" />
              <QrBtn :value="importUrl" small label="查看 Clash 导入链接二维码" modal-title="Clash 导入链接" />
            </DataItem>
            <DataItem label="节点筛选">
              <NodeFilterSummary :filter="item.nodeFilter" />
            </DataItem>
          </DataView>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">关联节点（{{ associatedNodes.length }}）</CardTitle>
        </CardHeader>
        <CardContent>
          <p v-if="nodeStatus.loading && nodes.length === 0" class="text-sm text-muted-foreground" role="status">
            加载关联节点...
          </p>
          <Notice v-else-if="nodeStatus.error" tone="error" title="加载关联节点失败">
            {{ errorMessage(nodeStatus.error) }}
            <template #actions>
              <Button variant="secondary" size="sm" @click="void reloadNodes()">重试</Button>
            </template>
          </Notice>
          <p v-else-if="associatedNodes.length === 0" class="text-sm text-muted-foreground">
            暂无关联的自建节点。可在节点编辑器中设置关联；该关系不改变配置发布内容。
          </p>
          <ul v-else class="flex flex-col gap-2">
            <li
              v-for="node in associatedNodes"
              :key="node.id"
              class="flex min-w-0 flex-wrap items-center gap-2 text-sm"
            >
              <Route :to="{ name: 'node-detail', params: { id: node.id } }" variant="raw">
                {{ node.name || node.id }}
              </Route>
              <Badge v-if="node.protocol" variant="secondary">{{ node.protocol }}</Badge>
              <span class="font-mono text-xs text-muted-foreground">{{ node.ip }}</span>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">模板</CardTitle>
        </CardHeader>
        <CardContent>
          <CodeBlock :value="item.template" copy-label="复制 YAML 模板" :wrap="false" max-height="60vh" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">配置</CardTitle>
        </CardHeader>
        <CardContent>
          <RoutesConfigSummary :model-value="item.config" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">渲染结果</CardTitle>
          <CardAction>
            <template v-if="renderedVisible">
              <Button
                variant="ghost"
                size="sm"
                :disabled="renderedStatus.loading"
                aria-label="刷新渲染结果"
                @click="void reloadRendered()"
              >
                <RefreshCw aria-hidden="true" :class="renderedStatus.loading ? 'animate-spin' : ''" />
                刷新
              </Button>
              <Button
                variant="secondary"
                size="sm"
                :aria-expanded="true"
                :aria-controls="renderedContentId"
                @click="void toggleRendered()"
              >
                隐藏
              </Button>
            </template>
            <Button
              v-else
              variant="secondary"
              size="sm"
              :aria-expanded="false"
              :aria-controls="renderedContentId"
              @click="void toggleRendered()"
            >
              展开
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent v-if="renderedVisible" :id="renderedContentId">
          <Notice v-if="renderedStatus.error" tone="error" title="加载渲染结果失败">
            {{ errorMessage(renderedStatus.error) }}
          </Notice>
          <p v-else-if="renderedStatus.loading && !rendered" class="text-sm text-muted-foreground" role="status">
            加载中...
          </p>
          <CodeBlock v-else :value="rendered" copy-label="复制渲染结果" :wrap="false" max-height="60vh" />
        </CardContent>
      </Card>
    </template>
  </PageDetail>
</template>
