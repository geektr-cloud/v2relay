<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { Notice } from "@acrux/ui/display";
import { Button } from "@acrux/ui/ui/button";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@acrux/ui/ui/field";
import { Input } from "@acrux/ui/ui/input";
import { useAuthStore } from "@/stores/auth";

const router = useRouter();
const auth = useAuthStore();

const username = ref("root");
const password = ref("");
const error = ref("");
const loading = ref(false);

const submit = async () => {
  if (loading.value) return;
  error.value = "";
  loading.value = true;
  try {
    await auth.login(username.value, password.value);
    const next = router.currentRoute.value.query.next;
    await router.push(typeof next === "string" ? next : "/");
  } catch (e) {
    error.value = e instanceof Error ? e.message : "登录失败";
  } finally {
    loading.value = false;
  }
};
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-background px-4">
    <form class="w-full max-w-sm" :aria-busy="loading" @submit.prevent="submit">
      <FieldSet>
        <FieldLegend>登录</FieldLegend>
        <FieldGroup>
          <Field>
            <FieldLabel for="username">用户名 <span aria-hidden="true">*</span></FieldLabel>
            <Input
              id="username"
              v-model="username"
              name="username"
              required
              autocomplete="username"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              enterkeyhint="next"
            />
          </Field>
          <Field>
            <FieldLabel for="password">API Token <span aria-hidden="true">*</span></FieldLabel>
            <Input
              id="password"
              v-model="password"
              name="password"
              type="password"
              required
              autocomplete="current-password"
              enterkeyhint="done"
            />
          </Field>
        </FieldGroup>
      </FieldSet>
      <Notice v-if="error" tone="error" title="登录失败" class="mt-4">{{ error }}</Notice>
      <div class="mt-4 flex justify-end">
        <Button type="submit" :disabled="loading">{{ loading ? "登录中..." : "登录" }}</Button>
      </div>
    </form>
  </div>
</template>
