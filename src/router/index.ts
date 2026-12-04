import { createRouter, createWebHistory } from "vue-router";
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

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/login",
      name: "login",
      component: LoginPage,
      meta: { public: true },
    },
    {
      path: "/settings",
      name: "settings",
      component: SettingPage,
    },
    {
      path: "/",
      name: "home",
      component: ProviderPage,
    },
    {
      path: "/subscriptions",
      name: "subscriptions",
      component: SubscriptionPage,
    },
    {
      path: "/subscriptions/:id",
      name: "subscription-detail",
      component: SubscriptionDetailPage,
    },
    {
      path: "/providers/:id",
      name: "provider-detail",
      component: ProviderDetailPage,
    },
    {
      path: "/tags",
      name: "tags",
      component: TagPage,
    },
    {
      path: "/tags/:id",
      name: "tag-detail",
      component: TagDetailPage,
    },
    {
      path: "/nodes",
      name: "nodes",
      component: NodePage,
    },
    {
      path: "/nodes/:id",
      name: "node-detail",
      component: NodeDetailPage,
    },
    {
      path: "/system-notices",
      name: "system-notices",
      component: SystemNoticePage,
    },
    {
      path: "/rulesets",
      name: "rulesets",
      component: RulesetPage,
    },
    {
      path: "/rulesets/:id",
      name: "ruleset-detail",
      component: RulesetDetailPage,
    },
    {
      path: "/app-configs",
      name: "app-configs",
      component: AppConfigPage,
    },
    {
      path: "/app-configs/:id",
      name: "app-config-detail",
      component: AppConfigDetailPage,
    },
    {
      path: "/routes",
      name: "routes",
      component: RoutePage,
    },
    {
      path: "/routes/:id",
      name: "route-detail",
      component: RouteDetailPage,
    },
    {
      path: "/static-files",
      name: "static-files",
      component: StaticFilePage,
    },
    {
      path: "/static-files/:id",
      name: "static-file-detail",
      component: StaticFileDetailPage,
    },
  ],
});

router.beforeEach(async (to) => {
  if (to.meta.public) return true;
  const { useAuthStore } = await import("@/stores/auth");
  const auth = useAuthStore();
  if (!auth.ready) await auth.check();
  if (!auth.authenticated) {
    return { name: "login", query: { next: to.fullPath } };
  }
  return true;
});

export default router;
