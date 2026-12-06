<script setup lang="ts">
import { DownloadCloud } from "@lucide/vue";
import { useAsyncState } from "@geektr.cloud/acrux-core";
import { useFormModel } from "@/components/acrux-ui/actions";
import { Notice } from "@/components/acrux-ui/display";
import { PageEntry } from "@/components/acrux-ui/page";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useRulesetStore } from "@/stores/rulesets";
import RulesetList from "./RulesetList.vue";

const { useAll, pullAll } = useRulesetStore();
const { create } = useFormModel(() => import("./RulesetEditor.vue"));

const [items, status, refresh] = useAll();
const [pullResult, pullStatus, executePullAll] = useAsyncState(() => pullAll(), null, { throwError: false });

const doPullAll = async () => {
  if (pullStatus.loading) return;
  await executePullAll();
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "未知错误");
</script>

<template>
  <PageEntry
    title="规则集"
    description="管理代理规则集，支持远程 URL 或内联内容。"
    :loading="status.loading"
    :error="status.error"
    :items="items"
    @retry="void refresh()"
    @create="create()"
  >
    <template #actions>
      <Button
        variant="secondary"
        size="icon"
        :disabled="pullStatus.loading"
        aria-label="拉取并解析全部规则集"
        title="拉取并解析全部规则集"
        @click="void doPullAll()"
      >
        <Spinner v-if="pullStatus.loading" />
        <DownloadCloud v-else aria-hidden="true" />
      </Button>
    </template>

    <Notice v-if="pullStatus.error" tone="error" title="拉取规则集失败">
      {{ errorMessage(pullStatus.error) }}
    </Notice>
    <Notice
      v-else-if="pullResult"
      :tone="pullResult.ok === pullResult.total ? 'success' : 'warning'"
      title="拉取规则集完成"
    >
      共 {{ pullResult.total }} 个规则集，成功 {{ pullResult.ok }} 个，失败 {{ pullResult.total - pullResult.ok }} 个。
    </Notice>
    <RulesetList />
  </PageEntry>
</template>
