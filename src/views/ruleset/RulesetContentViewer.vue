<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { Download, Eye, EyeOff, RefreshCw } from "@lucide/vue";
import { useAsyncState, useHonoApi } from "@geektr.cloud/acrux-core";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { AsyncError, CodeBlock, DateFormatter as DateView, Notice } from "@/components/acrux-ui/display";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ruleset } from "@server/core/rulesets";
import { client, throwIfUnauthorized } from "@/utils/api";

const props = defineProps<{ id: string; inline?: boolean }>();
const showContent = ref(false);
const contentId = `${useId()}-content`;

const getCacheStatus = useHonoApi((rulesetId: string) =>
  client.api.rulesets[":id"].status.$get({ param: { id: rulesetId } }),
);
const [cacheStatus, cacheStatusStatus, reloadCacheStatus] = useAsyncState<ruleset.RulesetCacheStatus | null>(
  () => (props.id ? getCacheStatus(props.id) : Promise.resolve(null)),
  null,
  { throwError: false },
);
watch(
  () => props.id,
  (value) => {
    if (value) void reloadCacheStatus();
  },
  { immediate: true },
);

const formatSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const forceReload = ref(false);
const forceRefreshResult = ref<"idle" | "success" | "error">("idle");

const fetchContent = async () => {
  const res = forceReload.value
    ? await client.api.rulesets[":id"].refresh.$post({ param: { id: props.id } })
    : await fetch(`/api/rulesets/${encodeURIComponent(props.id)}/content`);
  await throwIfUnauthorized(res);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) msg = body.error;
    } catch {
      // Error responses are not guaranteed to be JSON.
    }
    throw new Error(msg);
  }
  return await res.text();
};

const [content, status, reload] = useAsyncState(fetchContent, null, { throwError: false });

watch(showContent, (value) => {
  if (value) {
    forceRefreshResult.value = "idle";
    void reload();
  }
});

const doForceReload = async () => {
  forceReload.value = true;
  forceRefreshResult.value = "idle";
  try {
    await reload();
    forceRefreshResult.value = status.error ? "error" : "success";
  } catch {
    forceRefreshResult.value = "error";
  } finally {
    forceReload.value = false;
  }
  await reloadCacheStatus();
};

const retryContent = () => (forceRefreshResult.value === "error" ? doForceReload() : reload());

const display = computed(() => content.value ?? "");
const hasContent = computed(() => showContent.value && !!content.value);
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "未知错误");

const doDownload = () => {
  if (!content.value) return;
  const blob = new Blob([content.value], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ruleset-${props.id}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
</script>

<template>
  <Card>
    <CardHeader>
      <CardTitle class="text-base">规则内容</CardTitle>
      <CardAction class="flex items-center gap-2">
        <template v-if="hasContent">
          <CopyBtn :value="display" label="复制规则内容" variant="secondary" />
          <IconBtn
            :icon="Download"
            variant="secondary"
            aria-label="下载规则内容"
            title="下载规则内容"
            @click="doDownload"
          />
          <Separator as="span" orientation="vertical" class="mx-1 h-5" />
        </template>
        <IconBtn
          v-if="!inline"
          variant="secondary"
          :disabled="status.loading"
          aria-label="强制刷新规则内容"
          title="强制刷新规则内容"
          @click="void doForceReload()"
        >
          <RefreshCw aria-hidden="true" :class="status.loading ? 'animate-spin' : ''" />
        </IconBtn>
        <IconBtn
          :icon="showContent ? EyeOff : Eye"
          variant="secondary"
          :aria-label="showContent ? '收起规则内容' : '查看规则内容'"
          :title="showContent ? '收起内容' : '查看内容'"
          :aria-expanded="showContent"
          :aria-controls="contentId"
          @click="showContent = !showContent"
        />
      </CardAction>
    </CardHeader>
    <CardContent class="flex flex-col gap-3">
      <p v-if="cacheStatusStatus.loading" class="text-sm text-muted-foreground" role="status">加载缓存信息...</p>
      <Notice v-else-if="cacheStatusStatus.error" tone="error" title="加载缓存信息失败">
        {{ errorMessage(cacheStatusStatus.error) }}
      </Notice>
      <div v-else-if="cacheStatus" class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>来源</span>
        <span class="max-w-[24rem] truncate">{{ cacheStatus.sourceUrl }}</span>
        <Separator as="span" orientation="vertical" class="mx-1" />
        <span>大小</span>
        <span>{{ formatSize(cacheStatus.size) }}</span>
        <Separator as="span" orientation="vertical" class="mx-1" />
        <span>缓存于</span>
        <DateView :value="cacheStatus.cachedAt" format="distance" />
      </div>

      <p v-if="status.loading" class="text-sm text-muted-foreground" role="status">
        {{ forceReload ? "正在强制刷新规则内容…" : "加载中..." }}
      </p>
      <AsyncError
        v-else-if="status.error"
        :error="status.error"
        title="加载规则内容失败"
        retry-label="重新加载内容"
        @retry="void retryContent()"
      />
      <Notice v-else-if="!showContent && forceRefreshResult === 'success'" tone="success" title="规则内容已刷新">
        强制刷新成功，最新内容已加载；展开后可查看。
      </Notice>

      <div v-if="showContent" :id="contentId">
        <CodeBlock
          v-if="!status.loading && !status.error"
          :value="display"
          :copy="false"
          :wrap="false"
          max-height="60vh"
        />
      </div>
    </CardContent>
  </Card>
</template>
