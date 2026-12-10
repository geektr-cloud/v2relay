<script setup lang="ts">
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { PageDetail } from "@/components/acrux-ui/page";
import { RemovalBtn, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { DataItem, DataView, Link } from "@/components/acrux-ui/display";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Edit } from "@lucide/vue";
import { useProviderStore } from "@/stores/providers";
import SubscriptionList from "../subscription/SubscriptionList.vue";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useItem, useRemoval } = useProviderStore();
const { update } = useFormModel(() => import("./ProviderEditor.vue"));

const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const onRemoved = () => {
  void router.push({ name: "home" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '提供商详情'"
    :back-to="{ name: 'home' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="提供商不存在"
    empty-description="该提供商可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        aria-label="编辑提供商"
        title="编辑提供商"
        @click="update(item.id)"
      />
      <!-- v-show 保持组件挂载，确保缓存移除详情项后仍能触发 removed 导航。 -->
      <RemovalBtn
        v-show="item"
        :ctx="removal"
        message="确定删除此提供商？不可恢复。"
        trigger-label="删除提供商"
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
              <CopyBtn :value="item.id" label="复制提供商 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name }}</DataItem>
            <DataItem label="地址">
              <Link :href="item.url" variant="raw" />
            </DataItem>
            <DataItem label="同步标签">{{ item.syncTags ? "开启" : "关闭" }}</DataItem>
          </DataView>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle class="text-base">订阅条目</CardTitle>
        </CardHeader>
        <CardContent>
          <SubscriptionList :filter="(s) => s.providerId === id" />
        </CardContent>
      </Card>
    </template>
  </PageDetail>
</template>
