<script setup lang="ts">
import type { ComponentPublicInstance } from "vue";
import { computed, nextTick, ref, watch } from "vue";
import { ChevronLeft, ChevronRight } from "@lucide/vue";
import { useFormModel } from "@/components/acrux-ui/actions";
import { IconBtn } from "@/components/acrux-ui/base";
import { PageEntry } from "@/components/acrux-ui/page";
import { Button } from "@/components/ui/button";
import { useNodeStore } from "@/stores/nodes";
import NodeList from "./NodeList.vue";
import { clampNodePage, filterNodesBySource, nodePageCount, paginateNodes, type NodeSource } from "./node-pagination";

const tabs = [
  { id: "manual", label: "自建节点" },
  { id: "subscription", label: "订阅节点" },
] as const;

const { useAll } = useNodeStore();
const { create } = useFormModel(() => import("./NodeEditor.vue"));
const [items, status, refresh] = useAll();

// Keep the existing aggregate collection for selectors and filters; pagination
// is only a projection of the management table.
const activeTab = ref<NodeSource>("manual");
const page = ref(1);
const sourceItems = computed(() => filterNodesBySource(items.value, activeTab.value));
const resolvedPage = computed(() => clampNodePage(page.value, sourceItems.value.length));
const pageItems = computed(() => paginateNodes(sourceItems.value, resolvedPage.value));
const totalPages = computed(() => nodePageCount(sourceItems.value.length));
const sourceCount = (source: NodeSource) => filterNodesBySource(items.value, source).length;

watch(activeTab, () => {
  page.value = 1;
});
watch(resolvedPage, (value) => {
  page.value = value;
});

const tabElements: (HTMLElement | undefined)[] = [];
const setTabRef = (index: number, element: Element | ComponentPublicInstance | null) => {
  const candidate = element instanceof HTMLElement ? element : element && "$el" in element ? element.$el : undefined;
  if (candidate instanceof HTMLElement) tabElements[index] = candidate;
};
const activateTab = (index: number, moveFocus = false) => {
  const tab = tabs[index];
  if (!tab) return;
  activeTab.value = tab.id;
  if (moveFocus) {
    void nextTick(() => {
      const element = tabElements[index];
      const scrollOptions = { block: "nearest", inline: "nearest", container: "nearest" } as const;
      element?.focus();
      element?.scrollIntoView(scrollOptions);
    });
  }
};
const onTabKeydown = (event: KeyboardEvent, index: number) => {
  let next: number;
  if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
  else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tabs.length - 1;
  else return;

  event.preventDefault();
  activateTab(next, true);
};
</script>

<template>
  <PageEntry
    title="节点管理"
    description="管理自建节点与订阅同步节点的连接信息。"
    :loading="status.loading"
    :error="status.error"
    :items="sourceItems"
    @retry="void refresh()"
    @create="create()"
  >
    <template #toolbar>
      <div role="tablist" aria-label="节点来源" class="flex flex-nowrap overflow-x-auto border-b border-border">
        <Button
          v-for="(tab, index) in tabs"
          :id="`node-tab-${tab.id}`"
          :key="tab.id"
          :ref="(element) => setTabRef(index, element)"
          type="button"
          role="tab"
          variant="ghost"
          :tabindex="activeTab === tab.id ? 0 : -1"
          :aria-selected="activeTab === tab.id"
          class="relative flex-none rounded-none px-4"
          :class="
            activeTab === tab.id
              ? 'text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-current'
              : 'text-muted-foreground'
          "
          @click="activateTab(index)"
          @focus="activateTab(index)"
          @keydown="onTabKeydown($event, index)"
        >
          {{ tab.label }}
          <span class="text-xs text-muted-foreground">{{ sourceCount(tab.id) }}</span>
        </Button>
      </div>
    </template>

    <div role="tabpanel" :aria-labelledby="`node-tab-${activeTab}`">
      <div class="flex flex-col gap-4">
        <NodeList :items="pageItems" :total="sourceItems.length" />
        <nav class="flex flex-wrap items-center justify-between gap-2" aria-label="节点分页">
          <span class="text-sm text-muted-foreground">
            第 {{ resolvedPage }} / {{ totalPages }} 页，共 {{ sourceItems.length }} 个节点
          </span>
          <div class="flex items-center gap-1">
            <IconBtn
              :icon="ChevronLeft"
              :disabled="resolvedPage <= 1"
              aria-label="上一页节点"
              title="上一页"
              @click="page = resolvedPage - 1"
            />
            <IconBtn
              :icon="ChevronRight"
              :disabled="resolvedPage >= totalPages"
              aria-label="下一页节点"
              title="下一页"
              @click="page = resolvedPage + 1"
            />
          </div>
        </nav>
      </div>
    </div>
  </PageEntry>
</template>
