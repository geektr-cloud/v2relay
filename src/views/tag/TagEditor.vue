<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag } from "@/components/acrux-ui/display";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useTagStore } from "@/stores/tags";
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemDelete,
  TagsInputItemText,
} from "@/components/ui/tags-input";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useTagStore();
const [form, issues, status, submit] = useUpsert(id);

const formId = useId();
const nameId = `${formId}-name`;
const nameDescriptionId = `${nameId}-description`;
const nameErrorId = `${nameId}-error`;
const keywordsId = `${formId}-keywords`;
const keywordsDescriptionId = `${keywordsId}-description`;
const keywordsErrorId = `${keywordsId}-error`;
const nameErrors = computed(() => issues.errors("name"));
const keywordErrors = computed(() => issues.errors("keywords"));
</script>

<template>
  <FormShell
    :title="id ? '编辑标签' : '新建标签'"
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
        maxlength="32"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        placeholder="唯一名称，例如香港"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? `${nameDescriptionId} ${nameErrorId}` : nameDescriptionId"
        @input="issues.ingore('name')"
      />
      <FieldDescription :id="nameDescriptionId">名称是唯一的，用于标识标签，最多 32 个字符。</FieldDescription>
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="keywordErrors.length > 0">
      <FieldLabel :for="keywordsId">关键词</FieldLabel>
      <TagsInput v-model="form.keywords" @update:model-value="issues.ingore('keywords')">
        <TagsInputItem v-for="(item, index) in form.keywords" :key="`${item}-${index}`" :value="item">
          <TagsInputItemText />
          <TagsInputItemDelete :aria-label="`删除关键词 ${item}`" />
        </TagsInputItem>
        <TagsInputInput
          :id="keywordsId"
          name="keywords"
          placeholder="输入关键词后按回车"
          :aria-invalid="keywordErrors.length > 0"
          :aria-describedby="
            keywordErrors.length > 0 ? `${keywordsDescriptionId} ${keywordsErrorId}` : keywordsDescriptionId
          "
          @input="issues.ingore('keywords')"
        />
      </TagsInput>
      <FieldDescription :id="keywordsDescriptionId">关键词用于匹配节点，可添加多个。</FieldDescription>
      <FieldError :id="keywordsErrorId" :errors="keywordErrors" />
    </Field>
  </FormShell>
</template>
