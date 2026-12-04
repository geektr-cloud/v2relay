import { nextTick } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import { useAuthStore } from "@/stores/auth";

const LoginPage = () => import("../views/auth/LoginPage.vue");
const SettingPage = () => import("../views/setting/SettingPage.vue");
const ProviderPage = () => import("../views/provider/ProviderPage.vue");
const ProviderDetailPage = () => import("../views/provider/ProviderDetailPage.vue");
const SubscriptionPage = () => import("../views/subscription/SubscriptionPage.vue");
const SubscriptionDetailPage = () => import("../views/subscription/SubscriptionDetailPage.vue");
const TagPage = () => import("../views/tag/TagPage.vue");
const TagDetailPage = () => import("../views/tag/TagDetailPage.vue");
const NodePage = () => import("../views/node/NodePage.vue");
const NodeDetailPage = () => import("../views/node/NodeDetailPage.vue");
const SystemNoticePage = () => import("../views/system-notice/SystemNoticePage.vue");
const RulesetPage = () => import("../views/ruleset/RulesetPage.vue");
const RulesetDetailPage = () => import("../views/ruleset/RulesetDetailPage.vue");
const AppConfigPage = () => import("../views/app-config/AppConfigPage.vue");
const AppConfigDetailPage = () => import("../views/app-config/AppConfigDetailPage.vue");
const RoutePage = () => import("../views/route/RoutePage.vue");
const RouteDetailPage = () => import("../views/route/RouteDetailPage.vue");
const StaticFilePage = () => import("../views/static-file/StaticFilePage.vue");
const StaticFileDetailPage = () => import("../views/static-file/StaticFileDetailPage.vue");
const NotFoundPage = () => import("../views/NotFoundPage.vue");

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/login",
      name: "login",
      component: LoginPage,
      meta: { public: true, title: "登录" },
    },
    {
      path: "/settings",
      name: "settings",
      component: SettingPage,
      meta: { title: "设置" },
    },
    {
      path: "/",
      name: "home",
      component: ProviderPage,
      meta: { title: "提供商" },
    },
    {
      path: "/subscriptions",
      name: "subscriptions",
      component: SubscriptionPage,
      meta: { title: "订阅" },
    },
    {
      path: "/subscriptions/:id",
      name: "subscription-detail",
      component: SubscriptionDetailPage,
      meta: { title: "订阅详情" },
    },
    {
      path: "/providers/:id",
      name: "provider-detail",
      component: ProviderDetailPage,
      meta: { title: "提供商详情" },
    },
    {
      path: "/tags",
      name: "tags",
      component: TagPage,
      meta: { title: "标签" },
    },
    {
      path: "/tags/:id",
      name: "tag-detail",
      component: TagDetailPage,
      meta: { title: "标签详情" },
    },
    {
      path: "/nodes",
      name: "nodes",
      component: NodePage,
      meta: { title: "节点" },
    },
    {
      path: "/nodes/:id",
      name: "node-detail",
      component: NodeDetailPage,
      meta: { title: "节点详情" },
    },
    {
      path: "/system-notices",
      name: "system-notices",
      component: SystemNoticePage,
      meta: { title: "系统通知" },
    },
    {
      path: "/rulesets",
      name: "rulesets",
      component: RulesetPage,
      meta: { title: "规则集" },
    },
    {
      path: "/rulesets/:id",
      name: "ruleset-detail",
      component: RulesetDetailPage,
      meta: { title: "规则集详情" },
    },
    {
      path: "/app-configs",
      name: "app-configs",
      component: AppConfigPage,
      meta: { title: "配置" },
    },
    {
      path: "/app-configs/:id",
      name: "app-config-detail",
      component: AppConfigDetailPage,
      meta: { title: "配置详情" },
    },
    {
      path: "/routes",
      name: "routes",
      component: RoutePage,
      meta: { title: "路由" },
    },
    {
      path: "/routes/:id",
      name: "route-detail",
      component: RouteDetailPage,
      meta: { title: "路由详情" },
    },
    {
      path: "/static-files",
      name: "static-files",
      component: StaticFilePage,
      meta: { title: "静态文件" },
    },
    {
      path: "/static-files/:id",
      name: "static-file-detail",
      component: StaticFileDetailPage,
      meta: { title: "静态文件详情" },
    },
    {
      path: "/:pathMatch(.*)*",
      name: "not-found",
      component: NotFoundPage,
      meta: { title: "页面不存在" },
    },
  ],
});

router.beforeEach(async (to) => {
  if (to.meta.public) return true;
  const auth = useAuthStore();
  if (!auth.ready) await auth.check();
  if (!auth.authenticated) {
    return { name: "login", query: { next: to.fullPath } };
  }
  return true;
});

router.afterEach(async (to) => {
  if (typeof to.meta.title === "string") document.title = `${to.meta.title} | V2Relay`;
  await nextTick();
  document.getElementById("main-content")?.focus({ preventScroll: true });
});

export default router;
