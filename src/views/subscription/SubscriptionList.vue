<script setup lang="ts">
import { computed, useId } from "vue";
import { File, SquarePen, Trash2 } from "@lucide/vue";
import { useConfirmPopover, useFormModel } from "@/components/acrux-ui/actions";
import { IconBtn } from "@/components/acrux-ui/base";
import { DateFormatter as Date, Link, MultiLine, Route } from "@/components/acrux-ui/display";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useProviderStore } from "@/stores/providers";
import { useSubscriptionStore } from "@/stores/subscriptions";
import type { subscription } from "@server/core/subscriptions";

const props = defineProps<{ filter?: (item: subscription.Subscription) => boolean }>();

const { useAll, useRemoval } = useSubscriptionStore();
const [items] = useAll();
const filtered = computed(() => (props.filter ? items.value.filter(props.filter) : items.value));

const [providers] = useProviderStore().useAll();
const providerById = computed(() => new Map(providers.value.map((provider) => [provider.id, provider])));

const { update } = useFormModel(() => import("./SubscriptionEditor.vue"));
const removal = useConfirmPopover({
  message: (item) => `确定删除订阅 ${item?.name || item?.id || "该订阅"}？不可恢复。`,
  useRemoval,
});
const tableCaptionId = `${useId()}-subscription-table-caption`;
</script>

<template>
  <div v-if="filtered.length > 0">
    <removal.ConfirmPopover />
    <Table tabindex="0" role="region" :aria-labelledby="tableCaptionId">
      <TableCaption :id="tableCaptionId">共 {{ filtered.length }} 个订阅条目，可用方向键滚动表格</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">名称</TableHead>
          <TableHead scope="col">备注</TableHead>
          <TableHead scope="col">提供商</TableHead>
          <TableHead scope="col">订阅链接</TableHead>
          <TableHead scope="col">价格</TableHead>
          <TableHead scope="col">状态</TableHead>
          <TableHead scope="col">更新于</TableHead>
          <TableHead scope="col" class="w-[120px]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in filtered" :key="row.id">
          <TableCell>
            <Route :to="{ name: 'subscription-detail', params: { id: row.id } }">
              {{ row.name || "—" }}
            </Route>
          </TableCell>
          <TableCell>
            <MultiLine :value="row.remark" />
          </TableCell>
          <TableCell>
            <Route :to="{ name: 'provider-detail', params: { id: row.providerId } }">
              {{ providerById.get(row.providerId)?.name || row.providerId }}
            </Route>
          </TableCell>
          <TableCell>
            <div class="flex max-w-[40ch] flex-col gap-1">
              <Link
                v-for="(url, index) in row.urls"
                :key="`${row.id}-${index}`"
                :href="url"
                :copy-label="`复制订阅 ${row.name || row.id} 的链接 ${index + 1}`"
              />
              <span v-if="row.urls.length === 0" class="text-muted-foreground">—</span>
            </div>
          </TableCell>
          <TableCell>
            <span class="tabular-nums">{{ row.price.toFixed(2) }}</span>
            <span class="ml-0.5 text-xs text-muted-foreground">¥/GiB</span>
          </TableCell>
          <TableCell>
            <Badge :variant="row.enabled ? 'secondary' : 'destructive'">
              {{ row.enabled ? "已启用" : "已停用" }}
            </Badge>
          </TableCell>
          <TableCell>
            <Date :value="row.updatedAt" />
          </TableCell>
          <TableCell>
            <IconBtn as-child :aria-label="`查看订阅 ${row.name || row.id}`" :title="`查看订阅 ${row.name || row.id}`">
              <RouterLink :to="{ name: 'subscription-detail', params: { id: row.id } }">
                <File aria-hidden="true" />
              </RouterLink>
            </IconBtn>
            <IconBtn
              :icon="SquarePen"
              :aria-label="`编辑订阅 ${row.name || row.id}`"
              :title="`编辑订阅 ${row.name || row.id}`"
              @click="update(row.id)"
            />
            <IconBtn
              :icon="Trash2"
              class="text-destructive hover:text-destructive"
              :aria-label="`删除订阅 ${row.name || row.id}`"
              :title="`删除订阅 ${row.name || row.id}`"
              @click="(event: MouseEvent) => removal.open(event, row.id)"
            />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
</template>
