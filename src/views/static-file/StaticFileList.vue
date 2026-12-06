<script setup lang="ts">
import { useStaticFileStore } from "@/stores/static-files";
import { IconBtn } from "@/components/acrux-ui/base";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { Link, Route } from "@/components/acrux-ui/display";
import { File, SquarePen, Trash2 } from "@lucide/vue";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buildStaticFilePublicUrl } from "@server/core/static-files";

const { useAll, useRemoval } = useStaticFileStore();
const [items] = useAll();

const { update } = useFormModel(() => import("./StaticFileEditor.vue"));
const removal = useConfirmPopover({
  message: (item) => `确定删除静态文件 ${item?.name ?? "该文件"}？不可恢复。`,
  useRemoval,
});

const publicUrl = (name: string) => buildStaticFilePublicUrl(name, { origin: window.location.origin });
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" aria-labelledby="static-file-table-caption">
      <TableCaption id="static-file-table-caption">共 {{ items.length }} 个静态文件，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">URL</TableHead>
          <TableHead scope="col">过期 (秒)</TableHead>
          <TableHead scope="col">公开链接</TableHead>
          <TableHead scope="col" class="w-[120px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'static-file-detail', params: { id: row.id } }">
              {{ row.name }}
            </Route>
          </TableCell>
          <TableCell>
            <Link :href="row.url" class="max-w-[40ch]" :copy-label="`复制静态文件 ${row.name} 的源 URL`" />
          </TableCell>
          <TableCell>{{ row.expire }}</TableCell>
          <TableCell>
            <Link
              :href="publicUrl(row.name)"
              class="max-w-[40ch]"
              :copy-label="`复制静态文件 ${row.name} 的公开链接`"
            />
          </TableCell>
          <TableCell>
            <IconBtn as-child :aria-label="`查看静态文件 ${row.name}`" :title="`查看静态文件 ${row.name}`">
              <RouterLink :to="{ name: 'static-file-detail', params: { id: row.id } }">
                <File aria-hidden="true" />
              </RouterLink>
            </IconBtn>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑静态文件 ${row.name}`"
              :title="`编辑静态文件 ${row.name}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除静态文件 ${row.name}`"
              :title="`删除静态文件 ${row.name}`"
              @click="(e: MouseEvent) => removal.open(e, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
