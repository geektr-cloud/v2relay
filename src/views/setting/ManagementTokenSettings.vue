<script setup lang="ts">
import { computed, nextTick, ref, useId } from "vue";
import { useAsyncState, useHonoApi } from "@geektr.cloud/acrux-core";
import { ConfirmPopover, type ConfirmAction } from "@/components/acrux-ui/actions";
import { CopyBtn, Text } from "@/components/acrux-ui/base";
import { DataItem, DataView, DateFormatter, Notice } from "@/components/acrux-ui/display";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { client } from "@/utils/api";

const getManagementApiToken = useHonoApi(() => client.api.settings["api-token"].$get());
const createManagementApiToken = useHonoApi(() => client.api.settings["api-token"].$post());
const rotateManagementApiToken = useHonoApi(() => client.api.settings["api-token"].rotate.$post());
const setManagementApiTokenEnabled = useHonoApi((enabled: boolean) =>
  client.api.settings["api-token"].enabled.$patch({ json: { enabled } }),
);

const oneTimeToken = ref<string | null>(null);
const tokenAnnouncement = ref("");
const secretId = `management-api-token-${useId()}`;
const secretDescriptionId = `${secretId}-description`;
const oneTimeTokenTitleId = `${secretId}-title`;

const focusNewTokenExplanation = async (message: string) => {
  await nextTick();
  document.getElementById(oneTimeTokenTitleId)?.focus();
  tokenAnnouncement.value = message;
};

const loadToken = async () => {
  oneTimeToken.value = null;
  return getManagementApiToken();
};
const [tokenStatus, loadStatus, reloadToken] = useAsyncState(loadToken, null, {
  immediate: true,
});

const [, createStatus, createToken] = useAsyncState(async () => {
  tokenAnnouncement.value = "";
  const result = await createManagementApiToken();
  const { token, ...status } = result;
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("服务端未返回新的完整 API Token，此前显示的 Token 已保留。");
  }
  tokenStatus.value = status;
  oneTimeToken.value = token;
  await focusNewTokenExplanation("API Token 已生成，完整 Token 显示在下方。");
}, undefined);

const [, rotateStatus, rotateToken] = useAsyncState(async () => {
  tokenAnnouncement.value = "";
  const result = await rotateManagementApiToken();
  const { token, ...status } = result;
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("服务端未返回新的完整 API Token，此前显示的 Token 与状态已保留。");
  }
  tokenStatus.value = status;
  oneTimeToken.value = token;
}, undefined);

const [, toggleStatus, toggleToken] = useAsyncState(async () => {
  const current = tokenStatus.value;
  if (!current?.configured) throw new Error("API Token 尚未配置");
  tokenStatus.value = await setManagementApiTokenEnabled(!current.enabled);
}, undefined);

const rotateAction: ConfirmAction = [rotateStatus, rotateToken];
const toggleAction: ConfirmAction = [toggleStatus, toggleToken];
const busy = computed(() => loadStatus.loading || createStatus.loading || rotateStatus.loading || toggleStatus.loading);
const toggleMessage = computed(() =>
  tokenStatus.value?.configured && tokenStatus.value.enabled
    ? "停用后，使用此 API Token 的 Management API 请求将被拒绝。确认停用？"
    : "启用后，持有此 API Token 的自动化客户端可以访问 Management API。确认启用？",
);
const errorText = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught));
const selectSecret = (event: FocusEvent) => {
  if (event.currentTarget instanceof HTMLTextAreaElement) event.currentTarget.select();
};
</script>

<template>
  <section class="grid gap-4" aria-labelledby="management-token-title">
    <span role="status" aria-atomic="true" class="sr-only">{{ tokenAnnouncement }}</span>
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="grid min-w-0 gap-1">
        <Text id="management-token-title" variant="section">Management API Token</Text>
        <Text variant="muted"> 用于自动化 Management API 的 Bearer 认证。它与登录会话和订阅 Token 相互独立。 </Text>
      </div>
      <Button type="button" variant="secondary" :disabled="busy" @click="reloadToken">
        {{ loadStatus.loading ? "刷新中…" : "刷新状态" }}
      </Button>
    </header>

    <div v-if="loadStatus.loading" class="flex items-center gap-2 text-xs text-muted-foreground" role="status">
      <Spinner />
      正在加载 API Token 状态…
    </div>

    <Notice v-if="loadStatus.error" tone="error" title="API Token 状态加载失败">
      {{ errorText(loadStatus.error) }}
      <template #actions>
        <Button type="button" variant="secondary" @click="reloadToken">重试</Button>
      </template>
    </Notice>

    <Notice v-if="createStatus.error" tone="error" title="API Token 生成失败">
      {{ errorText(createStatus.error) }} 此前显示的完整 Token 未更改。
    </Notice>

    <Notice v-if="rotateStatus.error" tone="error" title="API Token 轮换结果未确认">
      {{ errorText(rotateStatus.error) }}
      此前显示的完整 Token 与状态已保留，但这不代表旧 Token 仍然有效。请先刷新状态核对，避免直接重复轮换。
    </Notice>

    <template v-if="tokenStatus">
      <Notice v-if="!tokenStatus.configured" tone="info" title="尚未配置 API Token">
        首次生成后，完整 Token 只在当前响应中显示一次。刷新页面或状态后无法找回。
      </Notice>

      <template v-else>
        <DataView>
          <DataItem label="状态">
            <span class="font-medium">{{ tokenStatus.enabled ? "已启用" : "已停用" }}</span>
            <span class="text-muted-foreground">
              {{ tokenStatus.enabled ? "可用于 Management API Bearer 认证" : "当前拒绝 Management API Bearer 认证" }}
            </span>
          </DataItem>
          <DataItem label="Token 后缀">
            <code>••••{{ tokenStatus.suffix }}</code>
          </DataItem>
          <DataItem label="创建时间">
            <DateFormatter :value="tokenStatus.createdAt" addition-distance />
          </DataItem>
          <DataItem label="最近轮换">
            <DateFormatter :value="tokenStatus.rotatedAt" addition-distance />
          </DataItem>
          <DataItem label="状态变更时间">
            <DateFormatter :value="tokenStatus.stateChangedAt" addition-distance />
          </DataItem>
        </DataView>
      </template>

      <section
        v-if="oneTimeToken"
        class="grid min-w-0 gap-3 border border-warning bg-warning/5 p-4"
        :aria-labelledby="oneTimeTokenTitleId"
      >
        <div class="grid gap-1">
          <Text
            :id="oneTimeTokenTitleId"
            variant="section"
            tabindex="-1"
            class="focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            完整 API Token 仅显示一次
          </Text>
          <p :id="secretDescriptionId" class="text-sm text-muted-foreground">
            请立即复制并保存到安全的凭据管理器。清除、刷新或离开此页面后无法再次查看。
          </p>
        </div>
        <div class="grid gap-1.5">
          <label :for="secretId" class="text-xs font-medium">完整 API Token</label>
          <Textarea
            :id="secretId"
            :model-value="oneTimeToken"
            readonly
            rows="3"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            class="min-h-20 resize-y font-mono break-all"
            :aria-describedby="secretDescriptionId"
            @focus="selectSecret"
          />
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <CopyBtn :value="oneTimeToken" label="复制完整 API Token" copied-text="已复制完整 API Token" />
          <span class="text-xs text-muted-foreground">复制完整 API Token</span>
          <Button type="button" variant="secondary" size="sm" class="ml-auto" @click="oneTimeToken = null">
            清除 Token
          </Button>
        </div>
      </section>

      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="!tokenStatus.configured" type="button" :disabled="busy" @click="createToken">
          <Spinner v-if="createStatus.loading" />
          {{ createStatus.loading ? "生成中…" : "生成 API Token" }}
        </Button>
        <template v-else>
          <ConfirmPopover
            :message="toggleMessage"
            :ctx="toggleAction"
            :confirm-label="tokenStatus.enabled ? '确认停用 API Token' : '确认启用 API Token'"
            cancel-label="取消状态变更"
            side="bottom"
            align="start"
          >
            <template #trigger>
              <Button type="button" :variant="tokenStatus.enabled ? 'destructive' : 'default'" :disabled="busy">
                {{ tokenStatus.enabled ? "停用 API Token" : "启用 API Token" }}
              </Button>
            </template>
          </ConfirmPopover>

          <ConfirmPopover
            message="轮换后旧 API Token 立即失效，已配置的自动化客户端必须更新。确认轮换？"
            :ctx="rotateAction"
            confirm-label="确认轮换 API Token"
            cancel-label="取消轮换"
            side="bottom"
            align="start"
            @removed="focusNewTokenExplanation('API Token 已轮换，新的完整 Token 显示在下方。')"
          >
            <template #trigger>
              <Button type="button" variant="secondary" :disabled="busy">
                {{ rotateStatus.loading ? "轮换中…" : "轮换 API Token" }}
              </Button>
            </template>
          </ConfirmPopover>
        </template>
      </div>
    </template>
  </section>
</template>
