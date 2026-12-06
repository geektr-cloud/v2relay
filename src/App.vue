<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { ModalsContainer } from "vue-final-modal";
import { LogOut } from "@lucide/vue";
import { IconBtn } from "@/components/acrux-ui/base";
import { Notice } from "@/components/acrux-ui/display";
import { Button } from "@/components/ui/button";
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

const logoutPending = ref(false);
const logoutError = ref<string | null>(null);
const chunkRecoveryNeeded = ref(false);

const onLogout = async () => {
  if (logoutPending.value) return;
  logoutPending.value = true;
  logoutError.value = null;
  try {
    await auth.logout();
  } catch {
    logoutError.value = "无法确认服务端已退出登录，当前可能仍处于登录状态。当前页面已保留，请检查连接后重试。";
    return;
  } finally {
    logoutPending.value = false;
  }
  await router.push({ name: "login" });
};

const onPreloadError = (event: Event) => {
  event.preventDefault();
  chunkRecoveryNeeded.value = true;
};
const reloadPage = () => window.location.reload();

onMounted(() => window.addEventListener("vite:preloadError", onPreloadError));
onBeforeUnmount(() => window.removeEventListener("vite:preloadError", onPreloadError));
</script>

<template>
  <div class="min-h-screen bg-background text-foreground">
    <ModalsContainer />
    <a
      href="#main-content"
      class="fixed left-4 top-4 z-50 -translate-y-24 bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:translate-y-0"
    >
      跳到主内容
    </a>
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
        <IconBtn
          v-if="route.name !== 'login'"
          :icon="LogOut"
          :disabled="logoutPending"
          :aria-label="logoutPending ? '正在登出' : '登出'"
          :title="logoutPending ? '正在登出' : '登出'"
          @click="onLogout"
        />
      </div>
    </header>

    <Notice v-if="chunkRecoveryNeeded" role="alert" tone="warning" title="页面资源加载失败" class="mx-4 mt-4">
      当前页面和表单已保留。请保存需要的内容，然后手动刷新页面以加载最新资源。
      <template #actions>
        <Button type="button" variant="secondary" @click="reloadPage">刷新页面恢复</Button>
      </template>
    </Notice>

    <Notice v-if="logoutError" role="alert" tone="error" title="无法确认登出结果" class="mx-4 mt-4">
      {{ logoutError }}
      <template #actions>
        <Button type="button" variant="secondary" :disabled="logoutPending" @click="onLogout">
          {{ logoutPending ? "正在重试…" : "重试登出" }}
        </Button>
      </template>
    </Notice>

    <main id="main-content" tabindex="-1" class="bg-background">
      <RouterView v-if="auth.authenticated || route.name === 'login'" />
      <div v-else class="flex min-h-svh items-center justify-center px-4 text-sm text-muted-foreground" role="status">
        正在恢复登录状态…
      </div>
    </main>
  </div>
</template>
