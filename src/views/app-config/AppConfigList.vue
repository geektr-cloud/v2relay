<script setup lang="ts">
import { useId } from "vue";
import { File, SquarePen, Trash2 } from "@lucide/vue";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { CopyBtn, IconBtn } from "@/components/acrux-ui/base";
import { QrBtn, Route } from "@/components/acrux-ui/display";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAppConfigStore } from "@/stores/app-configs";
import { appConfigClashImportUrl, appConfigSubscriptionUrl } from "./urls";

const { useAll, useRemoval } = useAppConfigStore();
const [items] = useAll();

const { update } = useFormModel(() => import("./AppConfigEditor.vue"));
const removal = useConfirmPopover({
  message: (item) => `确定删除配置 ${item?.name ?? "该配置"}？不可恢复。`,
  useRemoval,
});

const origin = location.origin;
const subUrl = (token: string) => appConfigSubscriptionUrl(origin, token);
const importUrl = (item: (typeof items.value)[number]) => appConfigClashImportUrl(origin, item);
const tableCaptionId = `${useId()}-app-config-table-caption`;
</script>

<template>
  <div v-if="items.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" :aria-labelledby="tableCaptionId">
      <TableCaption :id="tableCaptionId">共 {{ items.length }} 个配置，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col" class="w-[120px]">操作</TableHead>
          <TableHead scope="col" class="w-[100px]">订阅</TableHead>
          <TableHead scope="col" class="w-[100px]">导入</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in items" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'app-config-detail', params: { id: row.id } }">
              {{ row.name }}
            </Route>
          </TableCell>
          <TableCell>
            <IconBtn as-child :aria-label="`查看配置 ${row.name}`" :title="`查看配置 ${row.name}`">
              <RouterLink :to="{ name: 'app-config-detail', params: { id: row.id } }">
                <File aria-hidden="true" />
              </RouterLink>
            </IconBtn>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑配置 ${row.name}`"
              :title="`编辑配置 ${row.name}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除配置 ${row.name}`"
              :title="`删除配置 ${row.name}`"
              @click="(event: MouseEvent) => removal.open(event, row.id)"
            />
          </TableCell>
          <TableCell>
            <CopyBtn
              :value="subUrl(row.apiToken)"
              :label="`复制配置 ${row.name} 的订阅链接`"
              :title="row.apiToken ? `复制配置 ${row.name} 的订阅链接` : '需先在详情页轮换生成订阅 Token'"
            />
            <QrBtn
              :value="subUrl(row.apiToken)"
              :label="`查看配置 ${row.name} 的订阅链接二维码`"
              :modal-title="`配置 ${row.name} 的订阅链接`"
            />
          </TableCell>
          <TableCell>
            <CopyBtn
              :value="importUrl(row)"
              :label="`复制配置 ${row.name} 的 Clash 导入链接`"
              :title="row.apiToken ? `复制配置 ${row.name} 的 Clash 导入链接` : '需先轮换生成订阅 Token'"
            />
            <QrBtn
              :value="importUrl(row)"
              :label="`查看配置 ${row.name} 的 Clash 导入链接二维码`"
              :modal-title="`配置 ${row.name} 的 Clash 导入链接`"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
