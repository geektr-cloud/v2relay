<script setup lang="ts">
import { Trash2 } from "@lucide/vue";
import { useConfirmPopover } from "@/components/acrux-ui/actions";
import { IconBtn } from "@/components/acrux-ui/base";
import { DateFormatter } from "@/components/acrux-ui/display";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSystemNoticeStore } from "@/stores/system-notices";

const { useAll, useRemoval } = useSystemNoticeStore();
const [items] = useAll();

const removal = useConfirmPopover({
  message: "确定删除该通知？不可恢复。",
  useRemoval,
});
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" aria-labelledby="system-notice-table-caption">
      <TableCaption id="system-notice-table-caption">共 {{ items.length }} 条通知，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col" class="w-[180px]">创建时间</TableHead>
          <TableHead scope="col">内容</TableHead>
          <TableHead scope="col" class="w-[80px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id" class="align-top">
          <TableCell class="text-muted-foreground tabular-nums">
            <DateFormatter :value="row.createdAt" format="datetime" />
          </TableCell>
          <TableCell>
            <pre class="font-mono text-sm whitespace-pre-wrap break-words leading-relaxed text-foreground">{{
              row.message || "—"
            }}</pre>
          </TableCell>
          <TableCell>
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除通知 ${row.id}`"
              :title="`删除通知 ${row.id}`"
              @click="(e: MouseEvent) => removal.open(e, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
