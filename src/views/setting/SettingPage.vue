<script setup lang="ts">
import type { ComponentPublicInstance } from "vue";
import { nextTick, ref } from "vue";
import { PageEntry } from "@/components/acrux-ui/page";
import { Button } from "@/components/ui/button";
import ManagementTokenSettings from "./ManagementTokenSettings.vue";
import PasskeySettings from "./PasskeySettings.vue";

const tabs = [
  { id: "api-token", label: "API Token" },
  { id: "passkeys", label: "Passkey" },
] as const;
type SettingsTab = (typeof tabs)[number]["id"];

const activeTab = ref<SettingsTab>("api-token");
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
      element?.focus();
      element?.scrollIntoView({ block: "nearest", inline: "nearest" });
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
  <PageEntry title="设置" description="管理 Management API Token 与 Passkey 凭据。" class="max-w-4xl">
    <div class="w-full min-w-0">
      <div role="tablist" aria-label="设置分类" class="flex flex-nowrap overflow-x-auto border-b border-border">
        <Button
          v-for="(tab, index) in tabs"
          :id="`settings-tab-${tab.id}`"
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
        </Button>
      </div>

      <div role="tabpanel" aria-labelledby="settings-tab-api-token" :hidden="activeTab !== 'api-token'">
        <div class="pt-4"><ManagementTokenSettings /></div>
      </div>
      <div role="tabpanel" aria-labelledby="settings-tab-passkeys" :hidden="activeTab !== 'passkeys'">
        <div class="pt-4"><PasskeySettings /></div>
      </div>
    </div>
  </PageEntry>
</template>
