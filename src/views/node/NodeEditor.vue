<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag, Notice } from "@/components/acrux-ui/display";
import { TextArea } from "@/components/acrux-ui/fields";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemDelete,
  TagsInputItemText,
} from "@/components/ui/tags-input";
import { useNodeStore } from "@/stores/nodes";
import AppConfigSelect from "@/views/app-config/AppConfigSelect.vue";
import SubscriptionSelect from "@/views/subscription/SubscriptionSelect.vue";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useNodeStore();
const [form, issues, status, submit] = useUpsert(id);

const formId = useId();
const subscriptionId = `${formId}-subscription`;
const subscriptionDescriptionId = `${subscriptionId}-description`;
const subscriptionErrorId = `${subscriptionId}-error`;
const appConfigId = `${formId}-app-config`;
const appConfigDescriptionId = `${appConfigId}-description`;
const appConfigErrorId = `${appConfigId}-error`;
const nameId = `${formId}-name`;
const nameErrorId = `${nameId}-error`;
const protocolId = `${formId}-protocol`;
const protocolErrorId = `${protocolId}-error`;
const ipId = `${formId}-ip`;
const ipDescriptionId = `${ipId}-description`;
const ipErrorId = `${ipId}-error`;
const priceRateId = `${formId}-price-rate`;
const priceRateErrorId = `${priceRateId}-error`;
const priceId = `${formId}-price`;
const priceDescriptionId = `${priceId}-description`;
const priceErrorId = `${priceId}-error`;
const tagsId = `${formId}-tags`;
const tagsErrorId = `${tagsId}-error`;
const remarkId = `${formId}-remark`;
const remarkErrorId = `${remarkId}-error`;
const connInfoId = `${formId}-conn-info`;
const connInfoDescriptionId = `${connInfoId}-description`;

const manualSubscription = "manual";
const subscriptionSelection = computed<string | undefined>({
  get: () => form.subscriptionId ?? manualSubscription,
  set: (value) => {
    const next = !value || value === manualSubscription ? null : value;
    if (form.subscriptionId === next) return;
    form.subscriptionId = next;
    if (next !== null) form.appConfigId = null;
    issues.ingore("appConfigId");
  },
});
const subscriptionErrors = computed(() => issues.errors("subscriptionId"));
const appConfigErrors = computed(() => issues.errors("appConfigId"));
const nameErrors = computed(() => issues.errors("name"));
const protocolErrors = computed(() => issues.errors("protocol"));
const ipErrors = computed(() => issues.errors("ip"));
const priceRateErrors = computed(() => issues.errors("priceRate"));
const priceErrors = computed(() => issues.errors("price"));
const tagErrors = computed(() => issues.errors("tags"));
const remarkErrors = computed(() => issues.errors("remark"));
const connInfoErrors = computed(() => issues.errors("connInfo"));
const connInfoInvalid = ref(false);

const onConnInfoInvalid = (invalid: boolean) => {
  connInfoInvalid.value = invalid;
  issues.set("connInfo", invalid ? ["JSON 格式无效"] : undefined);
  if (!invalid) issues.ingore("connInfo");
};
const clearTagErrors = () => issues.ingore("tags");
</script>

<template>
  <FormShell
    :title="id ? '编辑节点' : '新建节点'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    class="max-w-xl"
    @close="emit('close')"
  >
    <FieldDescription v-if="id">
      <CopyTag :value="id" variant="raw" />
    </FieldDescription>
    <Notice v-if="form.subscriptionId !== null" tone="warning" title="订阅节点仅适合临时测试">
      对此节点的修改可能在下次订阅同步时被整体替换覆盖。需要长期保留的修改，请改用自建节点。
    </Notice>
    <Field :data-invalid="subscriptionErrors.length > 0">
      <FieldLabel :for="subscriptionId">节点来源</FieldLabel>
      <SubscriptionSelect
        :id="subscriptionId"
        v-model="subscriptionSelection"
        name="subscriptionId"
        allow-manual
        :manual-value="manualSubscription"
        :disabled="status.loading"
        :aria-invalid="subscriptionErrors.length > 0"
        :aria-describedby="
          subscriptionErrors.length > 0
            ? `${subscriptionDescriptionId} ${subscriptionErrorId}`
            : subscriptionDescriptionId
        "
        @update:model-value="issues.ingore('subscriptionId')"
      />
      <FieldDescription :id="subscriptionDescriptionId">
        自建节点不参与订阅同步；订阅来源节点会随对应订阅整体替换。
      </FieldDescription>
      <FieldError :id="subscriptionErrorId" :errors="subscriptionErrors" />
    </Field>
    <Field v-if="form.subscriptionId === null" :data-invalid="appConfigErrors.length > 0">
      <FieldLabel :for="appConfigId">关联配置</FieldLabel>
      <AppConfigSelect
        :id="appConfigId"
        v-model="form.appConfigId"
        name="appConfigId"
        :disabled="status.loading"
        :aria-invalid="appConfigErrors.length > 0"
        :aria-describedby="
          appConfigErrors.length > 0 ? `${appConfigDescriptionId} ${appConfigErrorId}` : appConfigDescriptionId
        "
        @update:model-value="issues.ingore('appConfigId')"
      />
      <FieldDescription :id="appConfigDescriptionId">
        仅自建节点可关联；关联只用于管理和展示，不改变配置发布内容。
      </FieldDescription>
      <FieldError :id="appConfigErrorId" :errors="appConfigErrors" />
    </Field>
    <Field :data-invalid="nameErrors.length > 0">
      <FieldLabel :for="nameId">名称</FieldLabel>
      <Input
        :id="nameId"
        v-model="form.name"
        name="name"
        maxlength="64"
        autocomplete="off"
        placeholder="节点名称"
        :disabled="status.loading"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? nameErrorId : undefined"
        @input="issues.ingore('name')"
      />
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="protocolErrors.length > 0">
      <FieldLabel :for="protocolId">协议</FieldLabel>
      <Input
        :id="protocolId"
        v-model="form.protocol"
        name="protocol"
        maxlength="32"
        autocomplete="off"
        spellcheck="false"
        placeholder="vmess / vless / trojan …"
        :disabled="status.loading"
        :aria-invalid="protocolErrors.length > 0"
        :aria-describedby="protocolErrors.length > 0 ? protocolErrorId : undefined"
        @input="issues.ingore('protocol')"
      />
      <FieldError :id="protocolErrorId" :errors="protocolErrors" />
    </Field>
    <Field :data-invalid="ipErrors.length > 0">
      <FieldLabel :for="ipId">IP <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="ipId"
        v-model="form.ip"
        name="ip"
        required
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        placeholder="192.0.2.1 或 2001:db8::1"
        :disabled="status.loading"
        :aria-invalid="ipErrors.length > 0"
        :aria-describedby="ipErrors.length > 0 ? `${ipDescriptionId} ${ipErrorId}` : ipDescriptionId"
        @input="issues.ingore('ip')"
      />
      <FieldDescription :id="ipDescriptionId">填写合法 IPv4 或 IPv6 地址，不含端口。</FieldDescription>
      <FieldError :id="ipErrorId" :errors="ipErrors" />
    </Field>
    <Field :data-invalid="priceRateErrors.length > 0">
      <FieldLabel :for="priceRateId">倍率 <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="priceRateId"
        v-model.number="form.priceRate"
        name="priceRate"
        type="number"
        required
        min="0"
        step="0.01"
        autocomplete="off"
        :disabled="status.loading"
        :aria-invalid="priceRateErrors.length > 0"
        :aria-describedby="priceRateErrors.length > 0 ? priceRateErrorId : undefined"
        @input="issues.ingore('priceRate')"
      />
      <FieldError :id="priceRateErrorId" :errors="priceRateErrors" />
    </Field>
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
      <FieldDescription :id="priceDescriptionId">由订阅单价 × 倍率自动计算；同步订阅时会覆盖。</FieldDescription>
      <FieldError :id="priceErrorId" :errors="priceErrors" />
    </Field>
    <Field :data-invalid="tagErrors.length > 0">
      <FieldLabel :for="tagsId">标签</FieldLabel>
      <TagsInput
        v-model="form.tags"
        :disabled="status.loading"
        :aria-invalid="tagErrors.length > 0"
        :aria-describedby="tagErrors.length > 0 ? tagsErrorId : undefined"
        @update:model-value="clearTagErrors"
        @focusin="clearTagErrors"
      >
        <TagsInputItem v-for="(tag, index) in form.tags" :key="`${tag}-${index}`" :value="tag">
          <TagsInputItemText />
          <TagsInputItemDelete
            type="button"
            :aria-label="`删除标签 ${tag}`"
            :title="`删除标签 ${tag}`"
            @click="clearTagErrors"
          />
        </TagsInputItem>
        <TagsInputInput :id="tagsId" name="tags" placeholder="输入标签后按回车" @input="clearTagErrors" />
      </TagsInput>
      <FieldError :id="tagsErrorId" :errors="tagErrors" />
    </Field>
    <Field :data-invalid="remarkErrors.length > 0">
      <FieldLabel :for="remarkId">备注</FieldLabel>
      <Textarea
        :id="remarkId"
        v-model="form.remark"
        name="remark"
        maxlength="512"
        rows="3"
        placeholder="可选，用于描述节点"
        :disabled="status.loading"
        :aria-invalid="remarkErrors.length > 0"
        :aria-describedby="remarkErrors.length > 0 ? remarkErrorId : undefined"
        @input="issues.ingore('remark')"
      />
      <FieldError :id="remarkErrorId" :errors="remarkErrors" />
    </Field>
    <Field :data-invalid="connInfoInvalid || connInfoErrors.length > 0">
      <FieldLabel :for="connInfoId">连接信息 (JSON) <span aria-hidden="true">*</span></FieldLabel>
      <FieldDescription :id="connInfoDescriptionId">填写合法 JSON 值；对象可直接用于协议导出。</FieldDescription>
      <TextArea
        :id="connInfoId"
        v-model="form.connInfo"
        codec="json"
        name="connInfo"
        required
        :disabled="status.loading"
        :aria-invalid="connInfoErrors.length > 0"
        :aria-describedby="connInfoDescriptionId"
        @update:invalid="onConnInfoInvalid"
      />
    </Field>
  </FormShell>
</template>
