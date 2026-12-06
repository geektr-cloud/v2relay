<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag } from "@/components/acrux-ui/display";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRulesetStore } from "@/stores/rulesets";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useRulesetStore();
const [form, issues, status, submit] = useUpsert(id);

// url and rules are mutex — typing one disables the other.
const urlDisabled = computed(() => form.rules.length > 0);
const rulesDisabled = computed(() => form.url.length > 0);
// vue-tsc 3.3.14 mishandles "//" in static component props.
const urlPlaceholder = "https://example.com/rules.yaml";

const formId = useId();
const nameId = `${formId}-name`;
const nameDescriptionId = `${nameId}-description`;
const nameErrorId = `${nameId}-error`;
const descriptionId = `${formId}-description`;
const descriptionErrorId = `${descriptionId}-error`;
const urlId = `${formId}-url`;
const urlDescriptionId = `${urlId}-description`;
const urlErrorId = `${urlId}-error`;
const rulesId = `${formId}-rules`;
const rulesDescriptionId = `${rulesId}-description`;
const rulesErrorId = `${rulesId}-error`;
const nameErrors = computed(() => issues.errors("name"));
const descriptionErrors = computed(() => issues.errors("description"));
const urlErrors = computed(() => issues.errors("url"));
const rulesErrors = computed(() => issues.errors("rules"));

const clearSourceIssues = () => {
  issues.ingore("url");
  issues.ingore("rules");
};
</script>

<template>
  <FormShell
    :title="id ? '编辑规则集' : '新建规则集'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    class="max-w-xl"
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
        minlength="1"
        maxlength="64"
        autocomplete="off"
        placeholder="规则集名称"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? `${nameDescriptionId} ${nameErrorId}` : nameDescriptionId"
        @input="issues.ingore('name')"
      />
      <FieldDescription :id="nameDescriptionId">名称唯一，长度为 1–64 个字符。</FieldDescription>
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="descriptionErrors.length > 0">
      <FieldLabel :for="descriptionId">描述</FieldLabel>
      <Input
        :id="descriptionId"
        v-model="form.description"
        name="description"
        placeholder="可选描述"
        :aria-invalid="descriptionErrors.length > 0"
        :aria-describedby="descriptionErrors.length > 0 ? descriptionErrorId : undefined"
        @input="issues.ingore('description')"
      />
      <FieldError :id="descriptionErrorId" :errors="descriptionErrors" />
    </Field>
    <Field :data-invalid="urlErrors.length > 0">
      <FieldLabel :for="urlId">URL</FieldLabel>
      <Input
        :id="urlId"
        v-model="form.url"
        name="url"
        type="url"
        :required="!form.rules"
        :disabled="urlDisabled"
        :placeholder="urlPlaceholder"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        :aria-invalid="urlErrors.length > 0"
        :aria-describedby="urlErrors.length > 0 ? `${urlDescriptionId} ${urlErrorId}` : urlDescriptionId"
        @input="clearSourceIssues"
      />
      <FieldDescription :id="urlDescriptionId">与下方“规则内容”互斥，必须且只能填写一项。</FieldDescription>
      <FieldError :id="urlErrorId" :errors="urlErrors" />
    </Field>
    <Field :data-invalid="rulesErrors.length > 0">
      <FieldLabel :for="rulesId">规则内容</FieldLabel>
      <Textarea
        :id="rulesId"
        v-model="form.rules"
        name="rules"
        :required="!form.url"
        :disabled="rulesDisabled"
        rows="10"
        placeholder="DOMAIN-SUFFIX,example.com&#10;IP-CIDR,10.0.0.0/8"
        class="font-mono text-xs"
        autocapitalize="none"
        spellcheck="false"
        :aria-invalid="rulesErrors.length > 0"
        :aria-describedby="rulesErrors.length > 0 ? `${rulesDescriptionId} ${rulesErrorId}` : rulesDescriptionId"
        @input="clearSourceIssues"
      />
      <FieldDescription :id="rulesDescriptionId">每行一条规则；填写后将忽略 URL 拉取。</FieldDescription>
      <FieldError :id="rulesErrorId" :errors="rulesErrors" />
    </Field>
  </FormShell>
</template>
