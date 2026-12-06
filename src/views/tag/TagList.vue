<script setup lang="ts">
import { useTagStore } from "@/stores/tags";
import { EmptyValue, IconBtn } from "@/components/acrux-ui/base";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { Route } from "@/components/acrux-ui/display";
import { SquarePen, Trash2 } from "@lucide/vue";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const { useAll, useRemoval } = useTagStore();
const [items] = useAll();
const { update } = useFormModel(() => import("./TagEditor.vue"));

const removal = useConfirmPopover({
  message: (item) => `确定删除标签 ${item?.name ?? "该标签"}？节点上已有的同名标签不会被修改。`,
  useRemoval,
});
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" aria-labelledby="tag-table-caption">
      <TableCaption id="tag-table-caption">共 {{ items.length }} 个标签，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">关键词</TableHead>
          <TableHead scope="col" class="w-[100px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'tag-detail', params: { id: row.id } }">
              {{ row.name }}
            </Route>
          </TableCell>
          <TableCell>
            <div v-if="row.keywords.length" class="flex flex-wrap gap-1">
              <Badge v-for="(kw, i) in row.keywords" :key="i" variant="outline">
                {{ kw }}
              </Badge>
            </div>
            <EmptyValue v-else />
          </TableCell>
          <TableCell>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑标签 ${row.name}`"
              :title="`编辑标签 ${row.name}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除标签 ${row.name}`"
              :title="`删除标签 ${row.name}`"
              @click="(e: MouseEvent) => removal.open(e, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
