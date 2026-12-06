<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag } from "@/components/acrux-ui/display";
import { MultiLineInput } from "@/components/acrux-ui/fields";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useSubscriptionStore } from "@/stores/subscriptions";
import ProviderSelect from "@/views/provider/ProviderSelect.vue";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useSubscriptionStore();
const [form, issues, status, submit] = useUpsert(id);
// vue-tsc 3.3.14 mishandles "//" in static component props.
const subscriptionUrlPlaceholder = "https://example.com/sub";

const formId = useId();
const providerId = `${formId}-provider`;
const providerErrorId = `${providerId}-error`;
const nameId = `${formId}-name`;
const nameErrorId = `${nameId}-error`;
const remarkId = `${formId}-remark`;
const remarkErrorId = `${remarkId}-error`;
const urlsId = `${formId}-urls`;
const urlsLabelId = `${urlsId}-label`;
const urlsDescriptionId = `${urlsId}-description`;
const urlsErrorId = `${urlsId}-error`;
const priceId = `${formId}-price`;
const priceDescriptionId = `${priceId}-description`;
const priceErrorId = `${priceId}-error`;
const enabledId = `${formId}-enabled`;
const enabledErrorId = `${enabledId}-error`;
const providerErrors = computed(() => issues.errors("providerId"));
const nameErrors = computed(() => issues.errors("name"));
const remarkErrors = computed(() => issues.errors("remark"));
const urlErrors = computed(() => issues.errors("urls"));
const priceErrors = computed(() => issues.errors("price"));
const enabledErrors = computed(() => issues.errors("enabled"));
</script>

<template>
  <FormShell
    :title="id ? '编辑订阅条目' : '新建订阅条目'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    class="max-w-xl"
    @close="emit('close')"
  >
    <FieldDescription v-if="id">
      <CopyTag :value="id" variant="raw" />
    </FieldDescription>
    <Field :data-invalid="providerErrors.length > 0">
      <FieldLabel :for="providerId">提供商 <span aria-hidden="true">*</span></FieldLabel>
      <ProviderSelect
        :id="providerId"
        v-model="form.providerId"
        name="providerId"
        required
        :disabled="status.loading"
        :aria-invalid="providerErrors.length > 0"
        :aria-describedby="providerErrors.length > 0 ? providerErrorId : undefined"
        @update:model-value="issues.ingore('providerId')"
      />
      <FieldError :id="providerErrorId" :errors="providerErrors" />
    </Field>
    <Field :data-invalid="nameErrors.length > 0">
      <FieldLabel :for="nameId">名称</FieldLabel>
      <Input
        :id="nameId"
        v-model="form.name"
        name="name"
        maxlength="64"
        autocomplete="off"
        placeholder="可选，便于识别"
        :disabled="status.loading"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? nameErrorId : undefined"
        @input="issues.ingore('name')"
      />
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="remarkErrors.length > 0">
      <FieldLabel :for="remarkId">备注</FieldLabel>
      <Textarea
        :id="remarkId"
        v-model="form.remark"
        name="remark"
        maxlength="512"
        rows="3"
        placeholder="可选，用于描述订阅"
        :disabled="status.loading"
        :aria-invalid="remarkErrors.length > 0"
        :aria-describedby="remarkErrors.length > 0 ? remarkErrorId : undefined"
        @input="issues.ingore('remark')"
      />
      <FieldError :id="remarkErrorId" :errors="remarkErrors" />
    </Field>
    <FieldSet :id="urlsId" name="urls" :data-invalid="urlErrors.length > 0">
      <FieldLegend :id="urlsLabelId" variant="label">订阅链接</FieldLegend>
      <FieldDescription :id="urlsDescriptionId">可留空；每行填写一个完整 URL，按顺序尝试同步。</FieldDescription>
      <MultiLineInput
        v-model="form.urls"
        role="group"
        :aria-labelledby="urlsLabelId"
        :aria-invalid="urlErrors.length > 0"
        :aria-describedby="urlErrors.length > 0 ? `${urlsDescriptionId} ${urlsErrorId}` : urlsDescriptionId"
        :tabindex="urlErrors.length > 0 ? -1 : undefined"
        :placeholder="subscriptionUrlPlaceholder"
        add-text="添加链接"
        :disabled="status.loading"
        @update:model-value="issues.ingore('urls')"
        @focusin="issues.ingore('urls')"
      />
      <FieldError :id="urlsErrorId" :errors="urlErrors" />
    </FieldSet>
    <Field :data-invalid="priceErrors.length > 0">
      <FieldLabel :for="priceId">价格 (¥/GiB) <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="priceId"
        v-model.number="form.price"
        name="price"
        type="number"
        required
        min="0"
        step="0.01"
        autocomplete="off"
        :disabled="status.loading"
        :aria-invalid="priceErrors.length > 0"
        :aria-describedby="priceErrors.length > 0 ? `${priceDescriptionId} ${priceErrorId}` : priceDescriptionId"
        @input="issues.ingore('price')"
      />
      <FieldDescription :id="priceDescriptionId">订阅单价，必须是不小于 0 的数字，可按 0.01 递增。</FieldDescription>
      <FieldError :id="priceErrorId" :errors="priceErrors" />
    </Field>
    <Field orientation="horizontal" class="flex items-center justify-between" :data-invalid="enabledErrors.length > 0">
      <FieldLabel :for="enabledId">启用</FieldLabel>
      <Switch
        :id="enabledId"
        v-model="form.enabled"
        name="enabled"
        :disabled="status.loading"
        :aria-invalid="enabledErrors.length > 0"
        :aria-describedby="enabledErrors.length > 0 ? enabledErrorId : undefined"
        @update:model-value="issues.ingore('enabled')"
      />
      <FieldError :id="enabledErrorId" :errors="enabledErrors" />
    </Field>
  </FormShell>
</template>
