import { createRouter, createWebHistory } from "vue-router";
import LoginPage from "../views/auth/LoginPage.vue";
import SettingPage from "../views/setting/SettingPage.vue";
import ProviderPage from "../views/provider/ProviderPage.vue";
import ProviderDetailPage from "../views/provider/ProviderDetailPage.vue";
import SubscriptionPage from "../views/subscription/SubscriptionPage.vue";
import SubscriptionDetailPage from "../views/subscription/SubscriptionDetailPage.vue";
import TagPage from "../views/tag/TagPage.vue";
import TagDetailPage from "../views/tag/TagDetailPage.vue";
import NodePage from "../views/node/NodePage.vue";
import NodeDetailPage from "../views/node/NodeDetailPage.vue";
import SystemNoticePage from "../views/system-notice/SystemNoticePage.vue";
import RulesetPage from "../views/ruleset/RulesetPage.vue";
import RulesetDetailPage from "../views/ruleset/RulesetDetailPage.vue";
import AppConfigPage from "../views/app-config/AppConfigPage.vue";
import AppConfigDetailPage from "../views/app-config/AppConfigDetailPage.vue";
import RoutePage from "../views/route/RoutePage.vue";
import RouteDetailPage from "../views/route/RouteDetailPage.vue";
import StaticFilePage from "../views/static-file/StaticFilePage.vue";
import StaticFileDetailPage from "../views/static-file/StaticFileDetailPage.vue";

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
