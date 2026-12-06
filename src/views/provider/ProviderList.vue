<script setup lang="ts">
import { useProviderStore } from "@/stores/providers";
import { IconBtn } from "@/components/acrux-ui/base";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { Link, Route } from "@/components/acrux-ui/display";
import { SquarePen, Trash2 } from "@lucide/vue";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const { useAll, useRemoval } = useProviderStore();
const [items] = useAll();
const { update } = useFormModel(() => import("./ProviderEditor.vue"));

const removal = useConfirmPopover({
  message: (item) => `确定删除提供商 ${item?.name ?? "该提供商"}？若仍有订阅条目将无法删除。`,
  useRemoval,
});
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" aria-labelledby="provider-table-caption">
      <TableCaption id="provider-table-caption">共 {{ items.length }} 个提供商，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">地址</TableHead>
          <TableHead scope="col">同步标签</TableHead>
          <TableHead scope="col" class="w-[100px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'provider-detail', params: { id: row.id } }">
              {{ row.name }}
            </Route>
          </TableCell>
          <TableCell>
            <Link :href="row.url" class="max-w-[40ch]" :copy-label="`复制提供商 ${row.name} 的地址`" />
          </TableCell>
          <TableCell>
            <Badge :variant="row.syncTags ? 'default' : 'secondary'">
              {{ row.syncTags ? "开启" : "关闭" }}
            </Badge>
          </TableCell>
          <TableCell>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑提供商 ${row.name}`"
              :title="`编辑提供商 ${row.name}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除提供商 ${row.name}`"
              :title="`删除提供商 ${row.name}`"
              @click="(e: MouseEvent) => removal.open(e, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
