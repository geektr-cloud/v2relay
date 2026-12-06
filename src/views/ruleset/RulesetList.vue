<script setup lang="ts">
import { File, SquarePen, Trash2 } from "@lucide/vue";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { IconBtn } from "@/components/acrux-ui/base";
import { DateFormatter as Date, Link, Route } from "@/components/acrux-ui/display";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useRulesetStore } from "@/stores/rulesets";

const { useAll, useRemoval } = useRulesetStore();
const [items] = useAll();

const { update } = useFormModel(() => import("./RulesetEditor.vue"));
const removal = useConfirmPopover({
  message: (item) => `确定删除规则集 ${item?.name ?? "该规则集"}？不可恢复。`,
  useRemoval,
});
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" aria-labelledby="ruleset-table-caption">
      <TableCaption id="ruleset-table-caption">共 {{ items.length }} 个规则集，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">描述</TableHead>
          <TableHead scope="col">URL</TableHead>
          <TableHead scope="col">更新于</TableHead>
          <TableHead scope="col" class="w-[120px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'ruleset-detail', params: { id: row.id } }">
              {{ row.name }}
            </Route>
          </TableCell>
          <TableCell>
            <span class="text-muted-foreground">{{ row.description || "—" }}</span>
          </TableCell>
          <TableCell>
            <Link v-if="row.url" :href="row.url" class="max-w-[40ch]" :copy-label="`复制规则集 ${row.name} 的 URL`" />
            <span v-else class="text-muted-foreground">内联规则</span>
          </TableCell>
          <TableCell>
            <Date :value="row.updatedAt" />
          </TableCell>
          <TableCell>
            <IconBtn as-child :aria-label="`查看规则集 ${row.name}`" :title="`查看规则集 ${row.name}`">
              <RouterLink :to="{ name: 'ruleset-detail', params: { id: row.id } }">
                <File aria-hidden="true" />
              </RouterLink>
            </IconBtn>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑规则集 ${row.name}`"
              :title="`编辑规则集 ${row.name}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除规则集 ${row.name}`"
              :title="`删除规则集 ${row.name}`"
              @click="(e: MouseEvent) => removal.open(e, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
