<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { useFileDialog } from "@vueuse/core";
import { Download, Eye, EyeOff, RefreshCw, Upload } from "@lucide/vue";
import { useAsyncState, useHonoApi } from "@geektr.cloud/acrux-core";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { AsyncError, CodeBlock, CopyTag, DateFormatter as DateView, Notice } from "@/components/acrux-ui/display";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { subscription } from "@server/core/subscriptions";
import { sniffContentType } from "@server/utils/sniff-content-type";
import { client, throwIfUnauthorized } from "@/utils/api";
import { useNodeStore } from "@/stores/nodes";
import { useSystemNoticeStore } from "@/stores/system-notices";
import { useAllTagsStore } from "@/stores/tags";
import { collectDerivedStateFailures, type DerivedStateFailure } from "./subscription-derived-state";

const props = withDefaults(defineProps<{ id: string; hasUrls?: boolean }>(), { hasUrls: true });
const showContent = ref(false);
const contentId = `${useId()}-content`;

const [, nodesStatus, reloadNodes] = useNodeStore().useAll();
const allTags = useAllTagsStore();
const [, systemNoticesStatus, reloadSystemNotices] = useSystemNoticeStore().useAll();
const derivedStateFailures = ref<DerivedStateFailure[]>([]);

const refreshDerivedState = async () => {
  derivedStateFailures.value = [];
  const results = await Promise.allSettled([reloadNodes(), allTags.load(true), reloadSystemNotices()]);
  derivedStateFailures.value = collectDerivedStateFailures([
    { label: "节点列表", error: nodesStatus.error, result: results[0] },
    { label: "标签", error: allTags.error, result: results[1] },
    { label: "系统通知", error: systemNoticesStatus.error, result: results[2] },
  ]);
  for (const failure of derivedStateFailures.value) {
    console.error(`Failed to refresh subscription-derived state: ${failure.label}`, failure.error);
  }
};

const syncSubscription = (subId: string, forceReload: boolean) =>
  client.api.subscriptions[":id"].sync.$post({ param: { id: subId }, json: { forceReload } });

const ensureSyncSucceeded = async (res: Awaited<ReturnType<typeof syncSubscription>>) => {
  await throwIfUnauthorized(res);
  if (res.ok) return;
  let message = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    // Error responses are not guaranteed to be JSON.
  }
  throw new Error(message);
};

// ── cache status ──────────────────────────────────────────────────────────────

const getCacheStatus = useHonoApi(async (subId: string) => {
  // Use the explicit action for potential materialization; the legacy status GET then reads its snapshot.
  const synced = await syncSubscription(subId, false);
  await ensureSyncSucceeded(synced);
  await synced.body?.cancel();
  return client.api.subscriptions[":id"].status.$get({
    param: { id: subId },
    header: { origin: location.origin },
  });
});
const [cacheStatus, cacheStatusStatus, reloadCacheStatus] = useAsyncState<subscription.SubscriptionCacheStatus | null>(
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

// ── subscription content (lazy) ───────────────────────────────────────────────

const forceReload = ref(false);

const fetchContent = async () => {
  const res = await syncSubscription(props.id, forceReload.value);
  await ensureSyncSucceeded(res);
  const contentType = res.headers.get("content-type") ?? "";
  const text = await res.text();
  return { text, contentType };
};

const [state, status, reload] = useAsyncState(fetchContent, null, { throwError: false });

watch(showContent, (value) => {
  if (value) void reload();
});

const doForceReload = async () => {
  forceReload.value = true;
  derivedStateFailures.value = [];
  let succeeded = false;
  try {
    await reload();
    succeeded = !status.error;
  } catch {
    // useAsyncState exposes the original content error through status.
  } finally {
    forceReload.value = false;
  }
  await reloadCacheStatus();
  if (succeeded) await refreshDerivedState();
};

// ── manual upload ─────────────────────────────────────────────────────────────

const MAX_BYTES = 5 * 1024 * 1024;

const extFromContentType = (contentType: string): string => {
  const lower = contentType.toLowerCase();
  if (lower.includes("json")) return "json";
  if (lower.includes("yaml") || lower.includes("yml")) return "yaml";
  return "txt";
};

const uploadStatus = ref<{ loading: boolean; error: unknown; success: boolean }>({
  loading: false,
  error: null,
  success: false,
});

const { open: openFileDialog, onChange: onFilesChange } = useFileDialog({
  multiple: false,
  reset: true,
});

onFilesChange(async (files) => {
  const file = files?.[0];
  if (!file) return;

  if (file.size === 0) {
    uploadStatus.value = { loading: false, error: new Error("文件为空"), success: false };
    return;
  }
  if (file.size > MAX_BYTES) {
    uploadStatus.value = {
      loading: false,
      error: new Error(`文件超过 ${MAX_BYTES / 1024 / 1024} MiB 限制`),
      success: false,
    };
    return;
  }

  derivedStateFailures.value = [];
  uploadStatus.value = { loading: true, error: null, success: false };
  try {
    const { type, content } = await sniffContentType(file, file.name);
    const res = await fetch(`/api/subscriptions/${encodeURIComponent(props.id)}/content`, {
      method: "PUT",
      headers: { "content-type": type },
      body: content,
    });
    await throwIfUnauthorized(res);
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        // Error responses are not guaranteed to be JSON.
      }
      throw new Error(message);
    }
    cacheStatus.value = subscription.cacheStatus.parse(await res.json());
    await refreshDerivedState();
    if (showContent.value) await reload();
  } catch (error) {
    uploadStatus.value = { loading: false, error, success: false };
    return;
  }
  uploadStatus.value = { loading: false, error: null, success: true };
});

const display = computed(() => {
  if (!state.value) return "";
  const { text, contentType } = state.value;
  if (contentType.toLowerCase().includes("application/json")) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
});

const isNodelist = computed(() => state.value?.contentType.toLowerCase().includes("nodelist") ?? false);

const nodelistLines = computed(() =>
  isNodelist.value && state.value
    ? state.value.text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    : [],
);

// ── copy / download (only meaningful once content is loaded) ──────────────────

const hasContent = computed(() => showContent.value && !!state.value);
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "未知错误");

const doDownload = async () => {
  if (!state.value) return;
  const { type } = await sniffContentType(display.value);
  const extension = extFromContentType(type);
  const blob = new Blob([display.value], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `subscription-${props.id}.${extension}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};
</script>

<template>
  <Card>
    <CardHeader>
      <CardTitle class="text-base">订阅内容</CardTitle>
      <CardAction class="flex items-center gap-2">
        <template v-if="hasContent">
          <CopyBtn :value="display" label="复制订阅内容" variant="secondary" />
          <IconBtn
            :icon="Download"
            variant="secondary"
            aria-label="下载订阅内容"
            title="下载订阅内容"
            @click="void doDownload()"
          />
          <Separator as="span" orientation="vertical" class="mx-1 h-5" />
        </template>
        <IconBtn
          variant="secondary"
          :disabled="status.loading || !hasUrls"
          :aria-label="hasUrls ? '强制刷新订阅内容' : '订阅无 URL，同步已关闭'"
          :title="hasUrls ? '强制刷新' : '订阅无 URL，同步已关闭'"
          @click="void doForceReload()"
        >
          <RefreshCw aria-hidden="true" :class="status.loading ? 'animate-spin' : ''" />
        </IconBtn>
        <IconBtn
          :icon="Upload"
          variant="secondary"
          :disabled="uploadStatus.loading"
          aria-label="上传订阅内容"
          title="上传订阅内容"
          @click="openFileDialog()"
        />
        <IconBtn
          :icon="showContent ? EyeOff : Eye"
          variant="secondary"
          :aria-label="showContent ? '收起订阅内容' : '查看订阅内容'"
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
        <span>类型</span>
        <span class="max-w-[24rem] truncate">{{ cacheStatus.contentType }}</span>
        <Separator as="span" orientation="vertical" class="mx-1" />
        <span>缓存于</span>
        <DateView :value="cacheStatus.cachedAt" format="distance" />
      </div>

      <p v-if="uploadStatus.loading" class="text-sm text-muted-foreground" role="status" aria-atomic="true">
        正在上传订阅内容并刷新派生状态…
      </p>
      <Notice v-else-if="uploadStatus.error" tone="error" role="status" aria-atomic="true" title="上传订阅内容失败">
        {{ errorMessage(uploadStatus.error) }}
      </Notice>
      <Notice v-else-if="uploadStatus.success" tone="success" role="status" aria-atomic="true" title="上传订阅内容成功">
        订阅内容已保存。
      </Notice>

      <Notice
        v-if="derivedStateFailures.length > 0"
        tone="warning"
        aria-atomic="true"
        title="内容成功、部分派生状态失败"
      >
        订阅内容已成功更新，但部分派生状态可能不是最新结果。
        <ul class="mt-1 list-disc ps-5">
          <li v-for="failure in derivedStateFailures" :key="failure.label">
            {{ failure.label }}：{{ errorMessage(failure.error) }}
          </li>
        </ul>
      </Notice>

      <div v-if="showContent" :id="contentId">
        <p v-if="status.loading" class="text-sm text-muted-foreground" role="status">加载中...</p>
        <AsyncError
          v-else-if="status.error"
          :error="status.error"
          title="加载订阅内容失败"
          retry-label="重新加载内容"
          @retry="void reload()"
        />
        <div v-else-if="isNodelist" class="flex max-h-[60vh] flex-col gap-2 overflow-auto">
          <CopyTag v-for="(line, index) in nodelistLines" :key="index" :value="line" />
        </div>
        <CodeBlock v-else :value="display" :copy="false" :wrap="false" max-height="60vh" />
      </div>
    </CardContent>
  </Card>
</template>
