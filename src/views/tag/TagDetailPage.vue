<script setup lang="ts">
import { useRouteParams } from "@vueuse/router";
import { useRouter } from "vue-router";
import { PageDetail } from "@/components/acrux-ui/page";
import { RemovalBtn, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, EmptyValue, IconBtn } from "@/components/acrux-ui/base";
import { Separator } from "@/components/ui/separator";
import { DataItem, DataView } from "@/components/acrux-ui/display";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Edit } from "@lucide/vue";
import { useTagStore } from "@/stores/tags";

const id = useRouteParams<string>("id");
const router = useRouter();
const { useItem, useRemoval } = useTagStore();
const { update } = useFormModel(() => import("./TagEditor.vue"));

const [item, status, reload] = useItem(id);
const removal = useRemoval(id);

const onRemoved = () => {
  void router.push({ name: "tags" });
};
</script>

<template>
  <PageDetail
    :title="item?.name || '标签详情'"
    :back-to="{ name: 'tags' }"
    :loading="status.loading"
    :error="status.error"
    :empty="!status.loading && !item"
    empty-title="标签不存在"
    empty-description="该标签可能已被删除，或链接中的 ID 不正确。"
    @retry="void reload()"
  >
    <template #actions>
      <IconBtn
        v-if="item"
        :icon="Edit"
        variant="secondary"
        :aria-label="`编辑标签 ${item.name}`"
        :title="`编辑标签 ${item.name}`"
        @click="update(item.id)"
      />
      <RemovalBtn
        v-show="item"
        :ctx="removal"
        :message="`确定删除标签 ${item?.name}？不可恢复；节点上的同名标签不会被修改。`"
        :trigger-label="`删除标签 ${item?.name}`"
        @removed="onRemoved"
      />
    </template>

    <template v-if="item">
      <Card>
        <CardHeader>
          <CardTitle class="text-base">标签信息</CardTitle>
        </CardHeader>
        <CardContent>
          <DataView>
            <DataItem label="ID">
              {{ item.id }}
              <Separator as="span" orientation="vertical" class="mx-1" />
              <CopyBtn :value="item.id" label="复制标签 ID" />
            </DataItem>
            <DataItem label="名称">{{ item.name }}</DataItem>
            <DataItem label="关键词">
              <div v-if="item.keywords.length" class="flex flex-wrap gap-1">
                <Badge v-for="(kw, i) in item.keywords" :key="i" variant="outline">{{ kw }}</Badge>
              </div>
              <EmptyValue v-else />
            </DataItem>
          </DataView>
        </CardContent>
      </Card>
    </template>
  </PageDetail>
</template>
