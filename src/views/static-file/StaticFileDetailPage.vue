<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { Edit, RefreshCw } from "@lucide/vue";
import { useStaticFileStore } from "@/stores/static-files";
import { PageDetail } from "@/components/acrux-ui/page";
import { RemovalBtn, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { CopyTag, DataItem, DataView, DateFormatter as DateView, Link } from "@/components/acrux-ui/display";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAsyncState, useHonoApi } from "@geektr.cloud/acrux-core";
import { buildStaticFilePublicUrl, type staticFile } from "@server/core/static-files";
import { client, throwIfUnauthorized } from "@/utils/api";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useItem, useRemoval } = useStaticFileStore();
const { update } = useFormModel(() => import("./StaticFileEditor.vue"));
const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const publicUrl = computed(() =>
  item.value?.name ? buildStaticFilePublicUrl(item.value.name, { origin: location.origin }) : "",
);
const sha256Url = computed(() =>
  item.value?.name ? buildStaticFilePublicUrl(item.value.name, { origin: location.origin, sha256: true }) : "",
);

const getCacheStatus = useHonoApi((staticFileId: string) =>
  client.api["static-files"][":id"].status.$get({ param: { id: staticFileId } }),
);
const forceContentReload = ref(false);

const loadCache = async (): Promise<staticFile.CacheStatus | null> => {
  const currentId = item.value?.id;
  if (!currentId) return null;

  if (forceContentReload.value) {
    const response = await client.api["static-files"][":id"].refresh.$post({ param: { id: currentId } });
    await throwIfUnauthorized(response);
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error ?? `HTTP ${response.status}`);
    }
    // Content is a raw body, not JSON. It is refreshed only for its side effect.
    await response.body?.cancel();
  }

  return getCacheStatus(currentId);
};

const [cache, cacheRequest, loadCacheStatus] = useAsyncState<staticFile.CacheStatus | null>(loadCache, null, {
  throwError: false,
});
const cacheError = computed(() => {
  if (!cacheRequest.error) return "";
  return cacheRequest.error instanceof Error ? cacheRequest.error.message : "加载失败";
});

const forceReload = async () => {
  if (!item.value?.id) return;
  forceContentReload.value = true;
  try {
    await loadCacheStatus();
  } finally {
    forceContentReload.value = false;
  }
};

watch(
  () => item.value?.id,
  (value) => value && void loadCacheStatus(),
  { immediate: true },
);

const onRemoved = () => {
  void router.push({ name: "static-files" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '静态文件详情'"
    :back-to="{ name: 'static-files' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="静态文件不存在"
    empty-description="该静态文件可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑静态文件 ${item.name}`"
        :title="`编辑静态文件 ${item.name}`"
        @click="update(item.id)"
      />
      <RemovalBtn
        v-show="item"
        :ctx="removal"
        :message="`确定删除静态文件 ${item?.name}？不可恢复。`"
        :trigger-label="`删除静态文件 ${item?.name}`"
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
              <CopyBtn :value="item.id" label="复制静态文件 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name }}</DataItem>
            <DataItem label="URL">
              <Link :href="item.url" copy-label="复制源 URL" />
            </DataItem>
            <DataItem label="过期 (秒)">{{ item.expire }}</DataItem>
            <DataItem label="公开链接">
              <Link :href="publicUrl" copy-label="复制公开链接" />
            </DataItem>
            <DataItem label="SHA256 链接">
              <Link :href="sha256Url" copy-label="复制 SHA256 链接" />
            </DataItem>
          </DataView>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">缓存状态</CardTitle>
          <CardAction>
            <Button type="button" variant="secondary" :disabled="cacheRequest.loading" @click="forceReload">
              <RefreshCw aria-hidden="true" :class="cacheRequest.loading ? 'animate-spin' : ''" />
              强制刷新
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <p v-if="cacheRequest.loading" class="text-xs text-muted-foreground">加载中...</p>
          <p v-else-if="cacheError" class="text-xs text-destructive" role="alert">{{ cacheError }}</p>
          <DataView v-else-if="cache">
            <DataItem label="源 URL">
              <Link :href="cache.sourceUrl" copy-label="复制缓存源 URL" />
            </DataItem>
            <DataItem label="大小 (B)">{{ cache.size }}</DataItem>
            <DataItem label="内容类型">{{ cache.contentType }}</DataItem>
            <DataItem label="缓存时间">
              <DateView :value="cache.cachedAt" format="datetime" />
            </DataItem>
            <DataItem label="SHA256">
              <CopyTag :value="cache.sha256" copy-label="复制 SHA256" />
            </DataItem>
          </DataView>
        </CardContent>
      </Card>
    </template>
  </PageDetail>
</template>
