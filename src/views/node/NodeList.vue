<script setup lang="ts">
import { useId } from "vue";
import { File, SquarePen, Trash2 } from "@lucide/vue";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { Route } from "@/components/acrux-ui/display";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useNodeStore } from "@/stores/nodes";
import type { node } from "@server/core/nodes";

defineProps<{ items: node.AggregatedNode[]; total: number }>();

const { useRemoval } = useNodeStore();
const { update } = useFormModel(() => import("./NodeEditor.vue"));

const removal = useConfirmPopover({
  message: (item) => `确定删除节点 ${item?.name || item?.id || "该节点"}？不可恢复。`,
  useRemoval,
});
const tableCaptionId = `${useId()}-node-table-caption`;
const stringifyConnInfo = (value: node.Node["connInfo"]) => JSON.stringify(value, null, 2) ?? "null";
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" :aria-labelledby="tableCaptionId">
      <TableCaption :id="tableCaptionId">
        当前页 {{ items.length }} 个节点，共 {{ total }} 个，可用方向键滚动表格
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">协议</TableHead>
          <TableHead scope="col">IP</TableHead>
          <TableHead scope="col">倍率</TableHead>
          <TableHead scope="col">价格</TableHead>
          <TableHead scope="col">订阅</TableHead>
          <TableHead scope="col">连接信息</TableHead>
          <TableHead scope="col" class="w-[120px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableHead scope="row">
            <Route :to="{ name: 'node-detail', params: { id: row.id } }">
              {{ row.name || "—" }}
            </Route>
          </TableHead>
          <TableCell>
            <Badge v-if="row.protocol" variant="secondary">{{ row.protocol }}</Badge>
            <span v-else class="text-muted-foreground">—</span>
          </TableCell>
          <TableCell class="font-mono text-xs">{{ row.ip || "—" }}</TableCell>
          <TableCell>
            <Badge variant="outline">x{{ row.priceRate }}</Badge>
          </TableCell>
          <TableCell>
            <span class="tabular-nums">{{ row.price.toFixed(2) }}</span>
            <span class="ml-0.5 text-xs text-muted-foreground">¥/GiB</span>
          </TableCell>
          <TableCell>
            <Route v-if="row.subscription" :to="{ name: 'subscription-detail', params: { id: row.subscription.id } }">
              {{ row.subscription.name || row.subscription.id }}
            </Route>
            <Badge v-else variant="secondary">自建节点</Badge>
          </TableCell>
          <TableCell>
            <CopyBtn
              :value="stringifyConnInfo(row.connInfo)"
              :label="`复制节点 ${row.name || row.id} 的连接信息`"
              :title="`复制节点 ${row.name || row.id} 的连接信息`"
            />
          </TableCell>
          <TableCell>
            <IconBtn as-child :aria-label="`查看节点 ${row.name || row.id}`" :title="`查看节点 ${row.name || row.id}`">
              <RouterLink :to="{ name: 'node-detail', params: { id: row.id } }">
                <File aria-hidden="true" />
              </RouterLink>
            </IconBtn>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑节点 ${row.name || row.id}`"
              :title="`编辑节点 ${row.name || row.id}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除节点 ${row.name || row.id}`"
              :title="`删除节点 ${row.name || row.id}`"
              @click="(event: MouseEvent) => removal.open(event, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
