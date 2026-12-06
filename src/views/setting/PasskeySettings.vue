<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import type { InferResponseType } from "hono/client";
import { useRouter } from "vue-router";
import { useAsyncState, useHonoApi, type UseRemoval } from "@geektr.cloud/acrux-core";
import { useConfirmPopover } from "@/components/acrux-ui/actions";
import { Text } from "@/components/acrux-ui/base";
import { Notice } from "@/components/acrux-ui/display";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAuthStore } from "@/stores/auth";
import { client } from "@/utils/api";
import PubKeyEnrollment from "@/views/auth/PubKeyEnrollment.vue";
import { usePubKeyEnrollmentWorkflow, type PubKeyEnrollmentReconciliation } from "@/views/auth/pubkey-enrollment";
import PasskeyCredentialItem from "./PasskeyCredentialItem.vue";

type PasskeyCredential = InferResponseType<typeof client.api.settings.passkeys.$get>["items"][number];

const listPasskeys = useHonoApi(() => client.api.settings.passkeys.$get());
const renamePasskey = useHonoApi((id: string, name: string) =>
  client.api.settings.passkeys[":id"].$patch({ param: { id: encodeURIComponent(id) }, json: { name } }),
);
const deletePasskey = useHonoApi((id: string) =>
  client.api.settings.passkeys[":id"].$delete({ param: { id: encodeURIComponent(id) } }),
);

const LAST_PASSKEY_WARNING =
  "这是最后一把 Passkey。删除后将无法使用 Passkey 重新登录；当前会话会保留，退出后必须通过 GitHub GPG 授权重新登记。";

const auth = useAuthStore();
const router = useRouter();
const [data, listStatus, reloadPasskeys] = useAsyncState(listPasskeys, null, {
  immediate: true,
});
const items = computed(() => data.value?.items ?? []);
const errorText = (caught: unknown): string => (caught instanceof Error ? caught.message : String(caught));
const loadError = computed(() => errorText(listStatus.error));

const adding = ref(false);
const enrollmentSuccess = ref<string | null>(null);
const enrollmentNameFailure = ref<{ id: string; message: string } | null>(null);
const editingId = ref<string | null>(null);
const nameDraft = ref("");
const renaming = ref(false);
const renameError = ref<string | null>(null);

const refreshAfterMutation = async () => {
  await Promise.all([reloadPasskeys(), auth.refreshPasskeyStatus()]);
};

const usePasskeyRemoval: UseRemoval<PasskeyCredential> = (id) => {
  const item = computed(() => items.value.find((candidate) => candidate.id === id.value));
  const [, removeStatus, remove] = useAsyncState(async () => {
    if (!id.value) throw new Error("未选择要删除的 Passkey");
    await deletePasskey(id.value);
  }, undefined);

  return [removeStatus, remove, [item, listStatus, reloadPasskeys]];
};

const removal = useConfirmPopover<PasskeyCredential>({
  message: () =>
    items.value.length === 1 ? LAST_PASSKEY_WARNING : "确定删除此 Passkey？删除后，使用该凭据的认证器将无法登录。",
  useRemoval: usePasskeyRemoval,
  onRemoved: refreshAfterMutation,
});

const focusAddPasskeyButton = async () => {
  await nextTick();
  document.getElementById("add-passkey-button")?.focus();
};

const handleEnrolled = async ({ id, name }: { id: string; name: string }) => {
  adding.value = false;
  enrollmentSuccess.value = "服务端已确认添加新的 Passkey，可在凭据列表中管理。";
  enrollmentNameFailure.value = null;
  await focusAddPasskeyButton();
  if (name) {
    try {
      await renamePasskey(id, name);
    } catch (caught) {
      enrollmentNameFailure.value = { id, message: errorText(caught) };
    }
  }
  await refreshAfterMutation();
};

const startRename = (item: PasskeyCredential) => {
  if (renaming.value) return;
  editingId.value = item.id;
  nameDraft.value = item.name ?? "";
  renameError.value = null;
};

const cancelRename = () => {
  if (renaming.value) return;
  editingId.value = null;
  nameDraft.value = "";
  renameError.value = null;
};

const saveRename = async (id: string) => {
  if (renaming.value || editingId.value !== id) return;
  renaming.value = true;
  renameError.value = null;
  try {
    await renamePasskey(id, nameDraft.value.trim());
  } catch (caught) {
    renameError.value = errorText(caught);
    return;
  } finally {
    renaming.value = false;
  }

  editingId.value = null;
  nameDraft.value = "";
  if (enrollmentNameFailure.value?.id === id) {
    enrollmentNameFailure.value = null;
  }
  await reloadPasskeys();
};

const handleReconciled = async ({ id, name }: PubKeyEnrollmentReconciliation) => {
  if (id) await handleEnrolled({ id, name });
};

const refreshEnrollmentList = async (credentialId: string | null) => {
  await reloadPasskeys();
  if (listStatus.error) throw listStatus.error;
  return credentialId !== null && items.value.some((item) => item.id === credentialId);
};

const restoreEnrollmentSession = async () => {
  const next = router.currentRoute.value.fullPath;
  await auth.restoreSession();
  const authenticated = auth.authenticated;
  if (!authenticated) {
    await router.replace({ path: "/login", query: { next } });
  }
  return authenticated;
};

const enrollment = usePubKeyEnrollmentWorkflow({
  mode: "settings",
  showName: true,
  effects: {
    enrolled: handleEnrolled,
    reconciled: handleReconciled,
    refresh: refreshEnrollmentList,
    checkSession: restoreEnrollmentSession,
  },
});

const startAdding = async () => {
  enrollment.reset();
  enrollmentSuccess.value = null;
  adding.value = true;
  await nextTick();
  document.getElementById("passkey-enrollment")?.focus();
};

const cancelAdding = async () => {
  adding.value = false;
  await focusAddPasskeyButton();
};
</script>

<template>
  <section class="grid gap-4" aria-labelledby="passkey-settings-title">
    <removal.ConfirmPopover />

    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="grid min-w-0 gap-1">
        <Text id="passkey-settings-title" variant="section">Passkey 管理</Text>
        <Text variant="muted">管理可用于登录的凭据。添加凭据必须通过受信任的 GitHub GPG 私钥授权。</Text>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" :disabled="listStatus.loading" @click="reloadPasskeys">
          {{ listStatus.loading ? "刷新中…" : "刷新列表" }}
        </Button>
        <Button
          id="add-passkey-button"
          type="button"
          aria-controls="passkey-enrollment"
          :aria-expanded="adding"
          :disabled="adding"
          @click="startAdding"
        >
          添加 Passkey
        </Button>
      </div>
    </header>

    <div v-if="listStatus.loading" class="flex items-center gap-2 text-xs text-muted-foreground" role="status">
      <Spinner />
      正在加载 Passkey 列表…
    </div>

    <Notice v-if="listStatus.error" tone="error" title="Passkey 列表加载失败">
      {{ loadError }}
      <template #actions>
        <Button type="button" variant="secondary" @click="reloadPasskeys">重试</Button>
      </template>
    </Notice>

    <Notice v-if="enrollmentSuccess" tone="success" title="Passkey 已添加">
      {{ enrollmentSuccess }}
    </Notice>

    <Notice v-if="enrollmentNameFailure" tone="warning" title="Passkey 已登记，名称未保存">
      凭据已添加但名称未保存，可在列表中重命名，无需重新创建。
      <span v-if="enrollmentNameFailure.message" class="block">{{ enrollmentNameFailure.message }}</span>
    </Notice>

    <Notice v-if="renameError" tone="error" title="名称保存失败">
      {{ renameError }} 可修正后重试，或清空名称后保存。
    </Notice>

    <Notice
      v-if="!listStatus.loading && !listStatus.error && items.length === 0"
      tone="warning"
      title="尚未登记 Passkey"
    >
      当前会话仍然有效；退出后必须通过 GitHub GPG 授权重新登记，才能再次使用 Passkey 登录。
    </Notice>

    <ul v-if="items.length > 0" role="list" class="divide-y divide-border border-y border-border">
      <li v-for="item in items" :key="item.id" class="min-w-0">
        <PasskeyCredentialItem
          :item="item"
          :editing="editingId === item.id"
          :name-draft="nameDraft"
          :saving="renaming"
          @update:name-draft="nameDraft = $event"
          @start-rename="startRename(item)"
          @cancel-rename="cancelRename"
          @save-rename="saveRename(item.id)"
          @remove="(event: MouseEvent) => removal.open(event, item.id)"
        />
      </li>
    </ul>

    <div
      v-if="adding"
      id="passkey-enrollment"
      tabindex="-1"
      class="min-w-0 focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <PubKeyEnrollment
        :workflow="enrollment"
        variant="inline"
        show-name
        title="添加 Passkey"
        description="创建新的 Passkey，并使用受信任的 GitHub GPG 私钥签名授权。私钥不会离开本机，服务端确认后才会添加凭据。"
        @cancel="cancelAdding"
      />
    </div>
  </section>
</template>
