<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { PasskeyRequestError, sanitizeNext, supportsPasskeys } from "@geektr.cloud/acrux-auth";
import { Notice } from "@/components/acrux-ui/display";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { useAuthStore } from "@/stores/auth";
import { usePubKeyEnrollmentWorkflow } from "./pubkey-enrollment";

const PubKeyEnrollment = defineAsyncComponent(() => import("./PubKeyEnrollment.vue"));

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const loading = ref(false);
const loginError = ref<string | null>(null);
const enrollmentNotice = ref<string | null>(null);
const passkeySupported = ref<boolean | null>(null);
const preserveEnrollment = computed(() => enrollment.state.outcome === "uncertain");

const next = computed(() => sanitizeNext(typeof route.query.next === "string" ? route.query.next : undefined));
const initializing = computed(
  () =>
    !auth.ready ||
    (!preserveEnrollment.value &&
      (auth.passkeyStatusLoading || (auth.passkeyEnabled === null && !auth.passkeyStatusError))),
);

const loginErrorText = (caught: unknown): string => {
  if (caught instanceof DOMException) {
    if (caught.name === "NotAllowedError" || caught.name === "AbortError") {
      return "Passkey 登录已取消或未完成，请重试。";
    }
    if (caught.name === "SecurityError") {
      return "当前环境无法使用 Passkey，请通过 HTTPS 或 localhost 访问后重试。";
    }
    if (caught.name === "NotSupportedError") {
      return "当前浏览器或认证器不支持此 Passkey 操作。";
    }
  }
  if (caught instanceof PasskeyRequestError) {
    if (caught.status === 400 || caught.status === 401) {
      return "Passkey 验证失败，请重试。";
    }
    if (caught.status === 403) {
      return "登录请求被服务器拒绝，请刷新页面后重试。";
    }
    if (caught.status === 404) {
      return "未找到匹配的 Passkey，请使用已登记的凭据。";
    }
    if (caught.status === 410) {
      return "登录挑战已过期，请重试。";
    }
    if (caught.status === 503) {
      return "Passkey 服务暂不可用，请稍后重试。";
    }
  }
  if (caught instanceof TypeError) {
    return "网络错误，无法完成 Passkey 登录，请检查连接后重试。";
  }
  return "Passkey 登录失败，请稍后重试。";
};

const login = async () => {
  if (loading.value) return;
  loginError.value = null;
  loading.value = true;
  try {
    // 只在点击后检测并发起 WebAuthn，不使用 conditional UI 或自动弹窗。
    passkeySupported.value = await supportsPasskeys();
    if (!passkeySupported.value) {
      loginError.value = "当前环境不支持 Passkey，请使用支持 WebAuthn 的浏览器，并通过 HTTPS 或 localhost 访问。";
      return;
    }
    await auth.loginWithPasskey();
    await router.replace(next.value || "/");
  } catch (caught) {
    loginError.value = loginErrorText(caught);
  } finally {
    loading.value = false;
  }
};

const handleEnrolled = async () => {
  loginError.value = null;
  enrollmentNotice.value = "Passkey 登记成功，不会自动登录。请使用 Passkey 登录。";
  await auth.refreshPasskeyStatus();
};

const handleReconciled = () => {
  enrollmentNotice.value = "检测到已有 Passkey 完成登记。本次登记结果未确认，请使用已登记的 Passkey 登录。";
};

const refreshEnrollmentStatus = async () => {
  await auth.refreshPasskeyStatus();
  if (auth.passkeyStatusError) throw new Error("Passkey status is unknown");
  return auth.passkeyEnabled === true;
};

const enrollment = usePubKeyEnrollmentWorkflow({
  mode: "bootstrap",
  effects: {
    enrolled: handleEnrolled,
    reconciled: handleReconciled,
    refresh: refreshEnrollmentStatus,
  },
});

onMounted(() => {
  void supportsPasskeys().then(
    (supported) => {
      passkeySupported.value = supported;
    },
    () => {
      passkeySupported.value = false;
    },
  );
  if (!auth.ready) void auth.check();
  else void auth.refreshPasskeyStatus();
});
</script>

<template>
  <div class="min-h-svh w-full bg-background text-foreground">
    <div
      v-if="initializing"
      class="flex min-h-svh items-center justify-center gap-2 px-4 text-sm text-muted-foreground"
      role="status"
    >
      <Spinner />
      正在检查 Passkey 配置…
    </div>

    <div
      v-else-if="auth.passkeyStatusError && !preserveEnrollment"
      class="flex min-h-svh items-center justify-center px-4 py-8"
    >
      <Card class="w-full max-w-sm">
        <CardHeader>
          <h1 class="text-lg font-medium">无法检查登录方式</h1>
          <CardDescription>尚未确认 Passkey 配置状态，请检查连接后重试。</CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" class="w-full" @click="auth.refreshPasskeyStatus">重新检查</Button>
        </CardContent>
      </Card>
    </div>

    <div v-else-if="auth.passkeyEnabled" class="flex min-h-svh items-center justify-center px-4 py-8">
      <Card class="w-full max-w-sm">
        <CardHeader>
          <h1 class="text-lg font-medium">Passkey 登录</h1>
          <CardDescription>使用已登记的 Passkey 登录。</CardDescription>
        </CardHeader>
        <CardContent class="grid gap-4">
          <Notice v-if="enrollmentNotice" tone="success" title="Passkey 已登记">
            {{ enrollmentNotice }}
          </Notice>
          <Notice v-if="passkeySupported === false" tone="warning" title="当前环境不支持 Passkey">
            请使用支持 WebAuthn 的浏览器，并确保通过 HTTPS 或 localhost 访问。
          </Notice>
          <Notice v-if="loginError" tone="error" title="登录失败">
            {{ loginError }}
          </Notice>
          <Button type="button" class="w-full" :disabled="loading || passkeySupported === false" @click="login">
            <Spinner v-if="loading" />
            {{ loading ? "等待 Passkey…" : "使用 Passkey 登录" }}
          </Button>
        </CardContent>
      </Card>
    </div>

    <PubKeyEnrollment v-else :workflow="enrollment" />
  </div>
</template>
