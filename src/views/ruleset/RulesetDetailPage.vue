<script setup lang="ts">
import { defineAsyncComponent, defineComponent, h } from "vue";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit } from "@lucide/vue";
import { RemovalButton, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, createAsyncLoaderRetry, IconBtn, Text, VSeparator } from "@/components/acrux-ui/base";
import { AsyncError, DataItem, DataView, DateFormatter as DateView, Link } from "@/components/acrux-ui/display";
import { PageDetail } from "@/components/acrux-ui/page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useRulesetStore } from "@/stores/rulesets";

const contentLoaderRetry = createAsyncLoaderRetry();
const RulesetContentViewer = contentLoaderRetry.withRetryBoundary(
  defineAsyncComponent({
    loader: () => import("./RulesetContentViewer.vue"),
    delay: 0,
    loadingComponent: defineComponent({
      name: "RulesetContentLoading",
      inheritAttrs: false,
      setup() {
        return () => h(Text, { variant: "muted", role: "status" }, "正在加载规则内容查看器…");
      },
    }),
    errorComponent: defineComponent({
      name: "RulesetContentError",
      inheritAttrs: false,
      props: { error: { type: null, required: true } },
      setup(props) {
        return () =>
          h(AsyncError, {
            error: props.error,
            title: "加载规则内容查看器失败",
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
const { useItem, useRemoval } = useRulesetStore();
const { update } = useFormModel(() => import("./RulesetEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const onRemoved = () => {
  void router.push({ name: "rulesets" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '规则集详情'"
    :back-to="{ name: 'rulesets' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="规则集不存在"
    empty-description="该规则集可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑规则集 ${item.name}`"
        :title="`编辑规则集 ${item.name}`"
        @click="update(item.id)"
      />
      <RemovalButton
        v-show="item"
        :ctx="removal"
        :message="`确定删除规则集 ${item?.name}？不可恢复。`"
        :trigger-label="`删除规则集 ${item?.name}`"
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
              <CopyBtn :value="item.id" label="复制规则集 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name }}</DataItem>
            <DataItem v-if="item.description" label="描述">{{ item.description }}</DataItem>
            <DataItem label="来源">
              <Badge v-if="item.rules" variant="secondary">内联</Badge>
              <Badge v-else-if="item.url" variant="outline">URL</Badge>
              <span v-else class="text-muted-foreground">未配置</span>
            </DataItem>
            <DataItem v-if="item.url" label="URL">
              <Link :href="item.url" copy-label="复制规则集 URL" />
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

      <RulesetContentViewer :id="item.id" :inline="!!item.rules" />
    </template>
  </PageDetail>
</template>
