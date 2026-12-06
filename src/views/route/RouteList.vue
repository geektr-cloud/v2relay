<script setup lang="ts">
import { useId } from "vue";
import { File, SquarePen, Trash2 } from "@lucide/vue";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { IconBtn } from "@/components/acrux-ui/base";
import { Route } from "@/components/acrux-ui/display";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useRouteStore } from "@/stores/routes";

const { useAll, useRemoval } = useRouteStore();
const [items] = useAll();

const { update } = useFormModel(() => import("./RouteEditor.vue"));
const removal = useConfirmPopover({
  message: (item) => `确定删除路由 ${item?.name ?? "该路由"}？不可恢复。`,
  useRemoval,
});
const tableCaptionId = `${useId()}-route-table-caption`;
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" :aria-labelledby="tableCaptionId">
      <TableCaption :id="tableCaptionId">共 {{ items.length }} 条路由，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">出站</TableHead>
          <TableHead scope="col">规则集数</TableHead>
          <TableHead scope="col">筛选类型</TableHead>
          <TableHead scope="col" class="w-[120px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'route-detail', params: { id: row.id } }">
              {{ row.name }}
            </Route>
          </TableCell>
          <TableCell>
            <Badge variant="secondary">{{ row.outbound }}</Badge>
          </TableCell>
          <TableCell>
            <Badge variant="outline">{{ row.rulesets.length }}</Badge>
          </TableCell>
          <TableCell>
            <Badge v-if="row.outbound === 'PROXY'" variant="secondary">{{ row.filter.type }}</Badge>
            <span v-else class="text-muted-foreground">—</span>
          </TableCell>
          <TableCell>
            <IconBtn as-child :aria-label="`查看路由 ${row.name}`" :title="`查看路由 ${row.name}`">
              <RouterLink :to="{ name: 'route-detail', params: { id: row.id } }">
                <File aria-hidden="true" />
              </RouterLink>
            </IconBtn>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑路由 ${row.name}`"
              :title="`编辑路由 ${row.name}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除路由 ${row.name}`"
              :title="`删除路由 ${row.name}`"
              @click="(event: MouseEvent) => removal.open(event, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
