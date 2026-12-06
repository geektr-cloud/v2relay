<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag } from "@/components/acrux-ui/display";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useRouteStore } from "@/stores/routes";
import { route } from "@server/core/routes";
import NodeFilter from "@/views/node/NodeFilter.vue";
import RulesetMultiSelect from "@/views/app-config/RulesetMultiSelect.vue";
import RouteConfigEditor from "./RouteConfigEditor.vue";
import RouteLoadBalanceConfigEditor from "./RouteLoadBalanceConfigEditor.vue";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useRouteStore();
const [form, issues, status, submit] = useUpsert(id);

const FEATURE_OPTIONS: { value: route.RouteFeature; label: string }[] = [
  { value: "direct", label: "DIRECT" },
  { value: "reject", label: "REJECT" },
];

const toggleFeature = (value: route.RouteFeature, checked: boolean) => {
  const selected = new Set(form.features);
  if (checked) selected.add(value);
  else selected.delete(value);
  form.features = [...selected];
};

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
const featuresId = `${formId}-features`;
const featuresLabelId = `${featuresId}-label`;
const featuresDescriptionId = `${featuresId}-description`;
const featuresErrorId = `${featuresId}-error`;
const featureId = (value: route.RouteFeature) => `${featuresId}-${value}`;
const configId = `${formId}-config`;
const configLabelId = `${configId}-label`;
const configDescriptionId = `${configId}-description`;
const configErrorId = `${configId}-error`;
const lbConfigId = `${formId}-lb-config`;
const lbConfigLabelId = `${lbConfigId}-label`;
const lbConfigDescriptionId = `${lbConfigId}-description`;
const lbConfigErrorId = `${lbConfigId}-error`;

const nameErrors = computed(() => issues.errors("name"));
const overrideNameErrors = computed(() => issues.errors("overrideName"));
const outboundErrors = computed(() => issues.errors("outbound"));
const rulesetErrors = computed(() => issues.errors("rulesets"));
const rulesErrors = computed(() => issues.errors("rules"));
const filterErrors = computed(() => issues.errors("filter"));
const featureErrors = computed(() => issues.errors("features"));
const configErrors = computed(() => issues.errors("config"));
const lbConfigErrors = computed(() => issues.errors("lb_config"));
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
    <FieldSet
      v-if="form.outbound === 'PROXY'"
      :id="featuresId"
      name="features"
      :data-invalid="featureErrors.length > 0"
      :aria-labelledby="featuresLabelId"
      :aria-describedby="
        featureErrors.length > 0 ? `${featuresDescriptionId} ${featuresErrorId}` : featuresDescriptionId
      "
    >
      <FieldLegend :id="featuresLabelId" variant="label">附加出站</FieldLegend>
      <FieldDescription :id="featuresDescriptionId">
        勾选后按 DIRECT、REJECT 的顺序追加到节点之后；未勾选则不添加。
      </FieldDescription>
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        <div v-for="option in FEATURE_OPTIONS" :key="option.value" class="flex items-center gap-1.5 text-sm">
          <input
            :id="featureId(option.value)"
            type="checkbox"
            name="features"
            :value="option.value"
            :checked="form.features.includes(option.value)"
            :disabled="status.loading"
            class="size-4 accent-primary"
            :aria-invalid="featureErrors.length > 0"
            :aria-describedby="
              featureErrors.length > 0 ? `${featuresDescriptionId} ${featuresErrorId}` : featuresDescriptionId
            "
            @change="
              toggleFeature(option.value, ($event.target as HTMLInputElement).checked);
              issues.ingore('features');
            "
          />
          <label :for="featureId(option.value)" class="flex min-h-11 cursor-pointer items-center font-mono">
            {{ option.label }}
          </label>
        </div>
      </div>
      <FieldError :id="featuresErrorId" :errors="featureErrors" />
    </FieldSet>
    <FieldSet
      v-if="form.outbound === 'PROXY'"
      :id="configId"
      name="config"
      :data-invalid="configErrors.length > 0"
      :aria-labelledby="configLabelId"
    >
      <FieldLegend :id="configLabelId" variant="label">代理组配置</FieldLegend>
      <FieldDescription :id="configDescriptionId">
        默认使用 url-test、https://www.gstatic.com/generate_204 和 tolerance 50。
      </FieldDescription>
      <RouteConfigEditor
        v-model="form.config"
        :disabled="status.loading"
        :invalid="configErrors.length > 0"
        :described-by="configErrors.length > 0 ? `${configDescriptionId} ${configErrorId}` : configDescriptionId"
        @update:model-value="issues.ingore('config')"
      />
      <FieldError :id="configErrorId" :errors="configErrors" />
    </FieldSet>
    <FieldSet
      v-if="form.outbound === 'PROXY'"
      :id="lbConfigId"
      name="lb_config"
      :data-invalid="lbConfigErrors.length > 0"
      :aria-labelledby="lbConfigLabelId"
    >
      <FieldLegend :id="lbConfigLabelId" variant="label">负载均衡配置</FieldLegend>
      <FieldDescription :id="lbConfigDescriptionId"
        >启用后，使用下列设置生成独立的 load-balance 子组。</FieldDescription
      >
      <RouteLoadBalanceConfigEditor
        v-model="form.lb_config"
        :disabled="status.loading"
        :invalid="lbConfigErrors.length > 0"
        :described-by="
          lbConfigErrors.length > 0 ? `${lbConfigDescriptionId} ${lbConfigErrorId}` : lbConfigDescriptionId
        "
        @update:model-value="issues.ingore('lb_config')"
      />
      <FieldError :id="lbConfigErrorId" :errors="lbConfigErrors" />
    </FieldSet>
  </FormShell>
</template>
