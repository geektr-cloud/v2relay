<script setup lang="ts">
import { computed, defineAsyncComponent, defineComponent, h } from "vue";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit } from "@lucide/vue";
import { RemovalButton, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, createAsyncLoaderRetry, IconBtn, Text, VSeparator } from "@/components/acrux-ui/base";
import {
  AsyncError,
  DataItem,
  DataView,
  DateFormatter as DateView,
  Link,
  MultiLine,
  Route,
} from "@/components/acrux-ui/display";
import { PageDetail } from "@/components/acrux-ui/page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useProviderStore } from "@/stores/providers";
import { useSubscriptionStore } from "@/stores/subscriptions";

const contentLoaderRetry = createAsyncLoaderRetry();
const SubscriptionContentViewer = contentLoaderRetry.withRetryBoundary(
  defineAsyncComponent({
    loader: () => import("./SubscriptionContentViewer.vue"),
    delay: 0,
    loadingComponent: defineComponent({
      name: "SubscriptionContentLoading",
      inheritAttrs: false,
      setup() {
        return () => h(Text, { variant: "muted", role: "status" }, "正在加载订阅内容查看器…");
      },
    }),
    errorComponent: defineComponent({
      name: "SubscriptionContentError",
      inheritAttrs: false,
      props: { error: { type: null, required: true } },
      setup(props) {
        return () =>
          h(AsyncError, {
            error: props.error,
            title: "加载订阅内容查看器失败",
            retryLabel: "重新加载查看器",
            onRetry: contentLoaderRetry.retry,
          });
      },
    }),
    onError: contentLoaderRetry.onError,
  }),
);

const id = useRouteParams<string>("id");
const router = useRouter();
const { useItem, useRemoval } = useSubscriptionStore();
const { update } = useFormModel(() => import("./SubscriptionEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const [providers] = useProviderStore().useAll();
const providerName = computed(
  () =>
    providers.value.find((provider) => provider.id === item.value?.providerId)?.name ?? item.value?.providerId ?? "—",
);

const onRemoved = () => {
  void router.push({ name: "subscriptions" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '订阅详情'"
    :back-to="{ name: 'subscriptions' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="订阅不存在"
    empty-description="该订阅可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑订阅 ${item.name || item.id}`"
        :title="`编辑订阅 ${item.name || item.id}`"
        @click="update(item.id)"
      />
      <RemovalButton
        v-show="item"
        :ctx="removal"
        :message="`确定删除订阅 ${item?.name || item?.id}？不可恢复。`"
        :trigger-label="`删除订阅 ${item?.name || item?.id}`"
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
              <VSeparator />
              <CopyBtn :value="item.id" label="复制订阅 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name || "—" }}</DataItem>
            <DataItem label="提供商">
              <Route :to="{ name: 'provider-detail', params: { id: item.providerId } }" variant="raw">
                {{ providerName }}
              </Route>
            </DataItem>
            <DataItem label="状态">
              <Badge :variant="item.enabled ? 'secondary' : 'destructive'">
                {{ item.enabled ? "启用" : "停用" }}
              </Badge>
            </DataItem>
            <DataItem label="价格">
              <span class="tabular-nums">{{ item.price.toFixed(2) }}</span>
              <span class="ml-1 text-xs text-muted-foreground">¥/GiB</span>
            </DataItem>
            <DataItem label="备注">
              <MultiLine :value="item.remark" />
            </DataItem>
            <DataItem label="创建时间">
              <DateView :value="item.createdAt" format="datetime" />
            </DataItem>
            <DataItem label="更新时间">
              <DateView :value="item.updatedAt" format="datetime" />
            </DataItem>
          </DataView>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">订阅链接</CardTitle>
        </CardHeader>
        <CardContent class="flex flex-col gap-2">
          <Link
            v-for="(url, index) in item.urls"
            :key="`${item.id}-${index}`"
            :href="url"
            :copy-label="`复制订阅链接 ${index + 1}`"
          />
          <span v-if="item.urls.length === 0" class="text-sm text-muted-foreground">未配置订阅链接</span>
        </CardContent>
      </Card>

      <SubscriptionContentViewer :id="item.id" :has-urls="item.urls.length > 0" />
    </template>
  </PageDetail>
</template>
