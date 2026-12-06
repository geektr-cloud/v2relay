<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag } from "@/components/acrux-ui/display";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useProviderStore } from "@/stores/providers";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useProviderStore();
const [form, issues, status, submit] = useUpsert(id);

const formId = useId();
const nameId = `${formId}-name`;
const nameDescriptionId = `${nameId}-description`;
const nameErrorId = `${nameId}-error`;
const urlId = `${formId}-url`;
const urlDescriptionId = `${urlId}-description`;
const urlErrorId = `${urlId}-error`;
const syncTagsId = `${formId}-sync-tags`;
const nameErrors = computed(() => issues.errors("name"));
const urlErrors = computed(() => issues.errors("url"));
</script>

<template>
  <FormShell
    :title="id ? '编辑提供商' : '新建提供商'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    @close="emit('close')"
  >
    <FieldDescription v-if="id">
      <CopyTag :value="id" variant="raw" />
    </FieldDescription>
    <Field :data-invalid="nameErrors.length > 0">
      <FieldLabel :for="nameId">名称</FieldLabel>
      <Input
        :id="nameId"
        v-model="form.name"
        name="name"
        required
        maxlength="32"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        placeholder="唯一名称，例如 company-a"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? `${nameDescriptionId} ${nameErrorId}` : nameDescriptionId"
        @input="issues.ingore('name')"
      />
      <FieldDescription :id="nameDescriptionId">名称是唯一的，用于标识提供商，最多 32 个字符。</FieldDescription>
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="urlErrors.length > 0">
      <FieldLabel :for="urlId">网址</FieldLabel>
      <Input
        :id="urlId"
        v-model="form.url"
        name="url"
        type="url"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        :aria-invalid="urlErrors.length > 0"
        :aria-describedby="urlErrors.length > 0 ? `${urlDescriptionId} ${urlErrorId}` : urlDescriptionId"
        @input="issues.ingore('url')"
      />
      <FieldDescription :id="urlDescriptionId">可留空，或填写完整的提供商网址。</FieldDescription>
      <FieldError :id="urlErrorId" :errors="urlErrors" />
    </Field>
    <Field orientation="horizontal" class="flex items-center justify-between">
      <FieldLabel :for="syncTagsId">同步标签</FieldLabel>
      <Switch :id="syncTagsId" v-model="form.syncTags" name="syncTags" />
    </Field>
  </FormShell>
</template>
