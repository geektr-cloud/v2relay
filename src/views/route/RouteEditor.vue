<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { FormShell } from "@acrux/ui/actions";
import { CopyTag } from "@acrux/ui/display";
import { JsonTextArea } from "@acrux/ui/fields";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@acrux/ui/ui/field";
import { Input } from "@acrux/ui/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@acrux/ui/ui/select";
import { Textarea } from "@acrux/ui/ui/textarea";
import { useRouteStore } from "@/stores/routes";
import { route } from "@server/core/routes";
import NodeFilter from "@/views/node/NodeFilter.vue";
import RulesetMultiSelect from "@/views/app-config/RulesetMultiSelect.vue";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useRouteStore();
const [form, issues, status, submit] = useUpsert(id);

const formId = useId();
const nameId = `${formId}-name`;
const nameDescriptionId = `${nameId}-description`;
const nameErrorId = `${nameId}-error`;
const overrideNameId = `${formId}-override-name`;
const overrideNameDescriptionId = `${overrideNameId}-description`;
const overrideNameErrorId = `${overrideNameId}-error`;
const outboundId = `${formId}-outbound`;
const outboundErrorId = `${outboundId}-error`;
const rulesetsId = `${formId}-rulesets`;
const rulesetsLabelId = `${rulesetsId}-label`;
const rulesetsErrorId = `${rulesetsId}-error`;
const rulesId = `${formId}-rules`;
const rulesDescriptionId = `${rulesId}-description`;
const rulesErrorId = `${rulesId}-error`;
const filterId = `${formId}-filter`;
const filterLabelId = `${filterId}-label`;
const filterErrorId = `${filterId}-error`;
const configId = `${formId}-config`;
const configDescriptionId = `${configId}-description`;
const configErrorId = `${configId}-error`;
const lbConfigId = `${formId}-lb-config`;
const lbConfigDescriptionId = `${lbConfigId}-description`;
const lbConfigErrorId = `${lbConfigId}-error`;

const nameErrors = computed(() => issues.errors("name"));
const overrideNameErrors = computed(() => issues.errors("overrideName"));
const outboundErrors = computed(() => issues.errors("outbound"));
const rulesetErrors = computed(() => issues.errors("rulesets"));
const rulesErrors = computed(() => issues.errors("rules"));
const filterErrors = computed(() => issues.errors("filter"));
const configErrors = computed(() => issues.errors("config"));
const lbConfigErrors = computed(() => issues.errors("lb_config"));
const configInvalid = ref(false);
const lbConfigInvalid = ref(false);

const onConfigInvalid = (invalid: boolean) => {
  configInvalid.value = invalid;
  issues.set("config", invalid ? ["JSON 格式无效"] : undefined);
  if (!invalid) issues.ingore("config");
};
const onLbConfigInvalid = (invalid: boolean) => {
  lbConfigInvalid.value = invalid;
  issues.set("lb_config", invalid ? ["JSON 格式无效"] : undefined);
  if (!invalid) issues.ingore("lb_config");
};
</script>

<template>
  <FormShell
    :title="id ? '编辑路由' : '新建路由'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    class="max-w-2xl"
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
        placeholder="路由名称"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? `${nameDescriptionId} ${nameErrorId}` : nameDescriptionId"
        @input="issues.ingore('name')"
      />
      <FieldDescription :id="nameDescriptionId">名称唯一，长度为 1–64 个字符。</FieldDescription>
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="overrideNameErrors.length > 0">
      <FieldLabel :for="overrideNameId">显示名</FieldLabel>
      <Input
        :id="overrideNameId"
        v-model="form.overrideName"
        name="overrideName"
        maxlength="64"
        autocomplete="off"
        placeholder="留空则用名称"
        :aria-invalid="overrideNameErrors.length > 0"
        :aria-describedby="
          overrideNameErrors.length > 0
            ? `${overrideNameDescriptionId} ${overrideNameErrorId}`
            : overrideNameDescriptionId
        "
        @input="issues.ingore('overrideName')"
      />
      <FieldDescription :id="overrideNameDescriptionId">生成订阅时优先使用此名，最多 64 个字符。</FieldDescription>
      <FieldError :id="overrideNameErrorId" :errors="overrideNameErrors" />
    </Field>
    <Field :data-invalid="outboundErrors.length > 0">
      <FieldLabel :for="outboundId">出站类型 <span aria-hidden="true">*</span></FieldLabel>
      <Select v-model="form.outbound" name="outbound" required @update:model-value="issues.ingore('outbound')">
        <SelectTrigger
          :id="outboundId"
          :aria-invalid="outboundErrors.length > 0"
          :aria-describedby="outboundErrors.length > 0 ? outboundErrorId : undefined"
        >
          <SelectValue placeholder="选择出站类型" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="value in route.OUTBOUND_VALUES" :key="value" :value="value">
            {{ value }}
          </SelectItem>
        </SelectContent>
      </Select>
      <FieldError :id="outboundErrorId" :errors="outboundErrors" />
    </Field>
    <FieldSet :id="rulesetsId" name="rulesets" :data-invalid="rulesetErrors.length > 0">
      <FieldLegend :id="rulesetsLabelId" variant="label">规则集</FieldLegend>
      <RulesetMultiSelect
        v-model="form.rulesets"
        name="rulesets"
        :aria-labelledby="rulesetsLabelId"
        :aria-invalid="rulesetErrors.length > 0"
        :aria-describedby="rulesetErrors.length > 0 ? rulesetsErrorId : undefined"
        @update:model-value="issues.ingore('rulesets')"
      />
      <FieldError :id="rulesetsErrorId" :errors="rulesetErrors" />
    </FieldSet>
    <Field :data-invalid="rulesErrors.length > 0">
      <FieldLabel :for="rulesId">附加规则</FieldLabel>
      <Textarea
        :id="rulesId"
        v-model="form.rules"
        name="rules"
        rows="6"
        placeholder="DOMAIN-SUFFIX,example.com&#10;IP-CIDR,10.0.0.0/8"
        class="font-mono text-xs"
        autocapitalize="none"
        spellcheck="false"
        :aria-invalid="rulesErrors.length > 0"
        :aria-describedby="rulesErrors.length > 0 ? `${rulesDescriptionId} ${rulesErrorId}` : rulesDescriptionId"
        @input="issues.ingore('rules')"
      />
      <FieldDescription :id="rulesDescriptionId">每行一条规则，追加于规则集之后。</FieldDescription>
      <FieldError :id="rulesErrorId" :errors="rulesErrors" />
    </Field>
    <FieldSet v-if="form.outbound === 'PROXY'" :id="filterId" name="filter" :data-invalid="filterErrors.length > 0">
      <FieldLegend :id="filterLabelId" variant="label">节点筛选</FieldLegend>
      <NodeFilter
        v-model="form.filter"
        :aria-invalid="filterErrors.length > 0"
        :aria-describedby="filterErrors.length > 0 ? filterErrorId : undefined"
        :tabindex="filterErrors.length > 0 ? -1 : undefined"
        @update:model-value="issues.ingore('filter')"
      />
      <FieldError :id="filterErrorId" :errors="filterErrors" />
    </FieldSet>
    <Field v-if="form.outbound === 'PROXY'" :data-invalid="configInvalid || configErrors.length > 0">
      <FieldLabel :for="configId">代理组配置 (JSON)</FieldLabel>
      <FieldDescription :id="configDescriptionId">
        null 时使用 url-test、https://www.gstatic.com/generate_204 和 tolerance 50。type 支持
        url-test、fallback、select。
      </FieldDescription>
      <JsonTextArea
        :id="configId"
        v-model="form.config"
        name="config"
        rows="8"
        autocapitalize="none"
        :disabled="status.loading"
        :aria-invalid="configErrors.length > 0"
        :aria-describedby="configErrors.length > 0 ? `${configDescriptionId} ${configErrorId}` : configDescriptionId"
        @update:invalid="onConfigInvalid"
        @update:model-value="issues.ingore('config')"
      />
      <FieldError :id="configErrorId" :errors="configErrors" />
    </Field>
    <Field v-if="form.outbound === 'PROXY'" :data-invalid="lbConfigInvalid || lbConfigErrors.length > 0">
      <FieldLabel :for="lbConfigId">负载均衡配置 (JSON)</FieldLabel>
      <FieldDescription :id="lbConfigDescriptionId">
        非 null 时生成“显示名 - 🔀”子组，并将其加入主代理组首项；strategy 支持
        round-robin、consistent-hashing、sticky-sessions。
      </FieldDescription>
      <JsonTextArea
        :id="lbConfigId"
        v-model="form.lb_config"
        name="lb_config"
        rows="9"
        autocapitalize="none"
        :disabled="status.loading"
        :aria-invalid="lbConfigErrors.length > 0"
        :aria-describedby="
          lbConfigErrors.length > 0 ? `${lbConfigDescriptionId} ${lbConfigErrorId}` : lbConfigDescriptionId
        "
        @update:invalid="onLbConfigInvalid"
        @update:model-value="issues.ingore('lb_config')"
      />
      <FieldError :id="lbConfigErrorId" :errors="lbConfigErrors" />
    </Field>
  </FormShell>
</template>
