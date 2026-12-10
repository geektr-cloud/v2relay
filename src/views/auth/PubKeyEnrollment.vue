<script setup lang="ts">
import { computed, onMounted, useId } from "vue";
import { PubKeyClient } from "@/components/acrux-ui/auth";
import { Text } from "@/components/acrux-ui/base";
import { Notice } from "@/components/acrux-ui/display";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { PUBKEY_ENROLLMENT_UNSUPPORTED_TEXT, type PubKeyEnrollmentWorkflow } from "./pubkey-enrollment";

const props = withDefaults(
  defineProps<{
    workflow: PubKeyEnrollmentWorkflow;
    variant?: "page" | "inline";
    showName?: boolean;
    title?: string;
    description?: string;
  }>(),
  {
    variant: "page",
    showName: false,
    title: "首次设置 Passkey",
    description: "创建 Passkey，并使用受信任的 GitHub GPG 私钥签名授权。私钥不会离开本机，登记完成后也不会自动登录。",
  },
);
const emit = defineEmits<{ cancel: [] }>();
const { state, initialize, loadKeys, refreshKeys, createPasskey, submit: onSubmit } = props.workflow;
const isPage = computed(() => props.variant === "page");
const nameId = `passkey-enrollment-name-${useId()}`;
const nameDescriptionId = `${nameId}-description`;

const contentSummary = computed(() => {
  const passkey = state.creating ? "创建中" : state.credential ? "已创建" : "未创建";
  return `Passkey：${passkey}`;
});

onMounted(() => {
  void initialize();
});
</script>

<template>
  <PubKeyClient
    v-if="state.keysState === 'ready'"
    v-model:fingerprint="state.fingerprint"
    :variant="isPage ? 'page' : 'modal'"
    :name="isPage ? 'v2relay-enrollment' : 'v2relay-passkey-add'"
    :message="state.message"
    :content-summary="contentSummary"
    :public-keys="state.keys"
    :loading="state.submitting"
    :disabled="state.creating || state.refreshing || state.enrolled || state.reconciling || state.sessionChecking"
    submit-label="提交 GPG 授权"
    loading-label="正在验证并写入…"
    @submit="onSubmit"
  >
    <template #guide>
      <div class="flex flex-wrap items-start justify-between gap-4">
        <header class="grid max-w-2xl gap-2">
          <Text :variant="isPage ? 'h1' : 'h3'">{{ props.title }}</Text>
          <Text variant="lead">{{ props.description }}</Text>
        </header>
        <div class="flex flex-wrap gap-2">
          <Button
            v-if="!isPage"
            type="button"
            variant="secondary"
            :disabled="
              state.creating || state.submitting || state.enrolled || state.reconciling || state.sessionChecking
            "
            @click="emit('cancel')"
          >
            取消
          </Button>
          <Button
            type="button"
            variant="secondary"
            :disabled="
              state.refreshing ||
              state.creating ||
              state.submitting ||
              state.enrolled ||
              state.reconciling ||
              state.sessionChecking
            "
            @click="refreshKeys"
          >
            {{ state.refreshing ? "刷新中…" : "刷新公钥" }}
          </Button>
        </div>
      </div>
    </template>

    <template #default>
      <section class="grid min-w-0 content-start gap-3" aria-labelledby="create-passkey-title">
        <div class="grid gap-1">
          <h2 id="create-passkey-title" class="text-xs font-medium">创建 Passkey</h2>
          <Text variant="muted">
            {{
              isPage
                ? "点击后由浏览器创建凭据；零凭据 attestation 不会写入登录会话。"
                : "点击后由浏览器创建凭据；此步骤仅生成待授权凭据，不会改变当前登录会话。"
            }}
          </Text>
        </div>
        <div v-if="props.showName" class="grid gap-1.5">
          <label :for="nameId" class="text-xs font-medium">Passkey 名称（可选）</label>
          <p :id="nameDescriptionId" class="text-xs text-muted-foreground">
            用于区分不同认证器，最多 100 个字符；登记后也可在列表中修改。
          </p>
          <Input
            :id="nameId"
            v-model="state.passkeyName"
            name="passkey_name"
            maxlength="100"
            :disabled="
              state.creating ||
              state.submitting ||
              state.refreshing ||
              state.enrolled ||
              state.reconciling ||
              state.sessionChecking ||
              state.passkeySupported === false
            "
            :aria-describedby="nameDescriptionId"
          />
        </div>
        <div>
          <Button
            type="button"
            class="w-full sm:w-auto"
            :disabled="
              state.creating ||
              state.submitting ||
              state.refreshing ||
              state.enrolled ||
              state.reconciling ||
              state.sessionChecking ||
              state.passkeySupported === false
            "
            @click="createPasskey"
          >
            {{ state.creating ? "等待 Passkey 对话框…" : state.credential ? "重新创建 Passkey" : "创建 Passkey" }}
          </Button>
        </div>
        <Text v-if="state.credential" variant="muted">
          待签名消息已生成。提交失败时可保留当前凭据与消息直接重试。
        </Text>
        <Notice v-if="state.passkeySupported === false" tone="warning" title="无法创建 Passkey">
          {{ PUBKEY_ENROLLMENT_UNSUPPORTED_TEXT }}
        </Notice>
        <Notice v-if="state.createError" tone="error" title="创建失败">
          {{ state.createError }}
        </Notice>
      </section>
    </template>

    <template #page-aside>
      <div class="grid gap-3">
        <Notice v-if="state.reconciling" tone="info" title="正在核对 Passkey 配置">
          {{
            isPage
              ? "登记结果尚未确认，正在查询服务器状态；不会自动登录。"
              : "登记结果尚未确认，正在刷新凭据列表；不会改变当前会话。"
          }}
        </Notice>
        <Notice v-if="state.keysMessage" tone="error" title="公钥刷新失败">
          {{ state.keysMessage }}
        </Notice>
        <Notice v-if="state.submitError" tone="error" title="授权登记未完成">
          {{ state.submitError }}
        </Notice>
        <Notice v-if="state.enrolled" tone="success" title="GPG 授权已验证">
          {{
            isPage ? "正在确认 Passkey 配置状态。随后请使用 Passkey 显式登录。" : "Passkey 已添加，正在刷新凭据列表。"
          }}
        </Notice>
      </div>
    </template>
  </PubKeyClient>

  <div
    v-else
    :class="isPage ? 'min-h-svh w-full bg-background text-foreground' : 'w-full min-w-0 bg-background text-foreground'"
  >
    <component
      :is="isPage ? 'div' : 'section'"
      :class="isPage ? 'mx-auto flex min-h-svh w-full max-w-xl items-center px-4 py-8' : 'w-full min-w-0'"
    >
      <Card class="w-full">
        <CardHeader>
          <component :is="isPage ? 'h1' : 'h3'" class="text-lg font-medium">{{ props.title }}</component>
          <CardDescription>{{ props.description }}</CardDescription>
        </CardHeader>
        <CardContent class="grid gap-4">
          <Notice v-if="state.keysState === 'disabled'" tone="warning" title="授权登记不可用">
            {{ state.keysMessage }}
          </Notice>
          <Notice v-else-if="state.keysState === 'error'" tone="error" title="公钥加载失败">
            {{ state.keysMessage }}
          </Notice>
          <Notice v-else tone="info" title="正在加载公钥">
            {{ state.keysMessage || "正在加载 GitHub GPG 公钥…" }}
          </Notice>
          <div class="flex flex-col gap-2 sm:flex-row">
            <Button
              v-if="!isPage"
              type="button"
              variant="secondary"
              class="w-full sm:w-auto"
              :disabled="state.refreshing || state.reconciling || state.sessionChecking"
              @click="emit('cancel')"
            >
              取消
            </Button>
            <Button
              type="button"
              variant="secondary"
              class="w-full sm:w-auto"
              :disabled="state.refreshing || state.sessionChecking"
              @click="loadKeys"
            >
              重新加载
            </Button>
            <Button
              type="button"
              class="w-full sm:w-auto"
              :disabled="state.refreshing || state.sessionChecking"
              @click="refreshKeys"
            >
              {{ state.refreshing ? "处理中…" : "刷新公钥" }}
            </Button>
          </div>
        </CardContent>
      </Card>
    </component>
  </div>
</template>
