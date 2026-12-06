<script setup lang="ts">
import { Trash2 } from "@lucide/vue";
import { ConfirmPopover, type ConfirmAction } from "@/components/acrux-ui/actions";
import { IconBtn } from "@/components/acrux-ui/base";
import { PageEntry } from "@/components/acrux-ui/page";
import { useSystemNoticeStore } from "@/stores/system-notices";
import SystemNoticeList from "./SystemNoticeList.vue";

const { useAll, useRemoveAll } = useSystemNoticeStore();
const [items, status, refresh] = useAll();
const [rmAllStatus, removeAll] = useRemoveAll();
const removeAllAction: ConfirmAction = [rmAllStatus, removeAll];
</script>

<template>
  <PageEntry
    title="系统通知"
    description="查看由服务端写入的系统通知；可逐条或全部删除。"
    :loading="status.loading"
    :error="status.error"
    :items="items"
    empty-title="暂无通知"
    @retry="void refresh()"
  >
    <template #actions>
      <ConfirmPopover
        v-if="items.length > 0"
        message="确定清空所有通知？不可恢复。"
        :ctx="removeAllAction"
        confirm-label="确认清空所有通知"
        cancel-label="取消清空"
        side="bottom"
        align="end"
      >
        <template #trigger>
          <IconBtn
            :icon="Trash2"
            variant="destructive"
            aria-label="清空所有通知"
            title="清空所有通知"
            :disabled="rmAllStatus.loading"
          />
        </template>
      </ConfirmPopover>
    </template>
    <SystemNoticeList />
  </PageEntry>
</template>
