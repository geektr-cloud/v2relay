<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag } from "@/components/acrux-ui/display";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useStaticFileStore } from "@/stores/static-files";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useStaticFileStore();
const [form, issues, status, submit] = useUpsert(id);
// vue-tsc 3.3.14 mishandles "//" in static component props.
const urlPlaceholder = "https://example.com/file.bin";

const formId = useId();
const nameId = `${formId}-name`;
const nameDescriptionId = `${nameId}-description`;
const nameErrorId = `${nameId}-error`;
const urlId = `${formId}-url`;
const urlDescriptionId = `${urlId}-description`;
const urlErrorId = `${urlId}-error`;
const expireId = `${formId}-expire`;
const expireDescriptionId = `${expireId}-description`;
const expireErrorId = `${expireId}-error`;
const nameErrors = computed(() => issues.errors("name"));
const urlErrors = computed(() => issues.errors("url"));
const expireErrors = computed(() => issues.errors("expire"));
</script>

<template>
  <FormShell
    :title="id ? '编辑静态文件' : '新建静态文件'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    @close="emit('close')"
  >
    <FieldDescription v-if="id">
      <CopyTag :value="id" variant="raw" />
    </FieldDescription>
    <Field :data-invalid="nameErrors.length > 0">
      <FieldLabel :for="nameId">名称 <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="nameId"
        v-model="form.name"
        name="name"
        required
        maxlength="256"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        placeholder="唯一名称，用于 /files/:name 访问"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? `${nameDescriptionId} ${nameErrorId}` : nameDescriptionId"
        @input="issues.ingore('name')"
      />
      <FieldDescription :id="nameDescriptionId">名称唯一，可包含单个斜杠，最多 256 个字符。</FieldDescription>
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="urlErrors.length > 0">
      <FieldLabel :for="urlId">URL <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="urlId"
        v-model="form.url"
        name="url"
        type="url"
        required
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        :placeholder="urlPlaceholder"
        :aria-invalid="urlErrors.length > 0"
        :aria-describedby="urlErrors.length > 0 ? `${urlDescriptionId} ${urlErrorId}` : urlDescriptionId"
        @input="issues.ingore('url')"
      />
      <FieldDescription :id="urlDescriptionId">填写完整的远端文件 URL。</FieldDescription>
      <FieldError :id="urlErrorId" :errors="urlErrors" />
    </Field>
    <Field :data-invalid="expireErrors.length > 0">
      <FieldLabel :for="expireId">缓存过期（秒） <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="expireId"
        v-model.number="form.expire"
        name="expire"
        type="number"
        required
        min="60"
        step="1"
        placeholder="86400"
        :aria-invalid="expireErrors.length > 0"
        :aria-describedby="expireErrors.length > 0 ? `${expireDescriptionId} ${expireErrorId}` : expireDescriptionId"
        @input="issues.ingore('expire')"
      />
      <FieldDescription :id="expireDescriptionId">最小 60，默认 86400 (1 天)</FieldDescription>
      <FieldError :id="expireErrorId" :errors="expireErrors" />
    </Field>
  </FormShell>
</template>
