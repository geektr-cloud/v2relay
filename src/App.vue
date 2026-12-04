<script setup lang="ts">
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { ModalsContainer } from "vue-final-modal";
import { LogOut } from "@lucide/vue";
import { IconBtn } from "@acrux/ui/base";
import { useAuthStore } from "@/stores/auth";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const navItems = [
  { to: "/", label: "提供商", routes: ["home", "provider-detail"] },
  { to: "/subscriptions", label: "订阅", routes: ["subscriptions", "subscription-detail"] },
  { to: "/nodes", label: "节点", routes: ["nodes", "node-detail"] },
  { to: "/rulesets", label: "规则集", routes: ["rulesets", "ruleset-detail"] },
  { to: "/routes", label: "路由", routes: ["routes", "route-detail"] },
  { to: "/app-configs", label: "配置", routes: ["app-configs", "app-config-detail"] },
  { to: "/static-files", label: "文件", routes: ["static-files", "static-file-detail"] },
  { to: "/tags", label: "标签", routes: ["tags", "tag-detail"] },
  { to: "/system-notices", label: "通知", routes: ["system-notices"] },
  { to: "/settings", label: "设置", routes: ["settings"] },
] as const;
const isActive = (names: readonly string[]) => typeof route.name === "string" && names.includes(route.name);
const navLinkClass = (active: boolean) =>
  [
    "no-underline transition-colors",
    active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
  ].join(" ");

const onLogout = async () => {
  try {
    await auth.logout();
  } finally {
    await router.push("/login");
  }
};
</script>

<template>
  <div class="min-h-screen bg-background text-foreground">
    <ModalsContainer />
    <header
      v-if="auth.authenticated"
      class="sticky top-0 z-10 flex h-14 items-center gap-4 border-b border-border bg-background/95 px-4 backdrop-blur supports-backdrop-filter:bg-background/80 sm:gap-6"
    >
      <RouterLink
        to="/"
        class="shrink-0 text-lg font-semibold tracking-tight text-foreground no-underline transition-colors hover:text-primary"
      >
        V2Relay
      </RouterLink>
      <nav aria-label="主导航" class="flex min-w-0 items-center gap-3 overflow-x-auto text-sm sm:gap-4">
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          :class="navLinkClass(isActive(item.routes))"
          :aria-current="isActive(item.routes) ? 'page' : undefined"
        >
          {{ item.label }}
        </RouterLink>
      </nav>
      <div class="ml-auto shrink-0">
        <IconBtn v-if="route.name !== 'login'" :icon="LogOut" aria-label="登出" title="登出" @click="onLogout" />
      </div>
    </header>
    <main class="bg-background">
      <RouterView v-if="auth.authenticated || route.name === 'login'" />
    </main>
  </div>
</template>
