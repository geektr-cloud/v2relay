<script setup lang="ts">
import { computed, useId } from "vue";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { route } from "@server/core/routes";

const DEFAULT_LB_CONFIG: route.RouteLoadBalanceConfig = {
  url: "https://www.gstatic.com/generate_204",
  "expected-status": 204,
  interval: 300,
  lazy: true,
  strategy: "round-robin",
  "hash-key": "",
};

const model = defineModel<route.RouteLoadBalanceConfig | null>({ required: true });
const props = withDefaults(defineProps<{ disabled?: boolean; invalid?: boolean; describedBy?: string }>(), {
  disabled: false,
  invalid: false,
  describedBy: undefined,
});

const id = useId();
const enabledId = `${id}-enabled`;
const urlId = `${id}-url`;
const expectedStatusId = `${id}-expected-status`;
const intervalId = `${id}-interval`;
const lazyId = `${id}-lazy`;
const strategyId = `${id}-strategy`;
const hashKeyId = `${id}-hash-key`;

const enabled = computed(() => model.value !== null);
const current = computed<route.RouteLoadBalanceConfig>(() => model.value ?? DEFAULT_LB_CONFIG);

const setEnabled = (value: boolean) => {
  model.value = value ? { ...DEFAULT_LB_CONFIG } : null;
};

const update = <K extends keyof route.RouteLoadBalanceConfig>(key: K, value: route.RouteLoadBalanceConfig[K]) => {
  model.value = { ...current.value, [key]: value };
};

const updateRequiredNumber = (key: "expected-status" | "interval", value: string | number | null) => {
  // Preserve an empty draft so the shared schema can report the missing required value.
  const next = { ...current.value, [key]: value === null || value === "" ? "" : Number(value) };
  model.value = next as route.RouteLoadBalanceConfig;
};
</script>

<template>
  <div class="flex flex-col gap-4 rounded-md border p-4">
    <Field orientation="horizontal">
      <div class="flex flex-col gap-1">
        <FieldLabel :for="enabledId">启用负载均衡</FieldLabel>
        <FieldDescription>生成“显示名 - 🔀”子组，并加入主代理组首项。</FieldDescription>
      </div>
      <Switch
        :id="enabledId"
        :model-value="enabled"
        name="lb_config.enabled"
        :disabled="props.disabled"
        :aria-invalid="props.invalid"
        :aria-describedby="props.describedBy"
        @update:model-value="setEnabled"
      />
    </Field>

    <template v-if="model !== null">
      <Field>
        <FieldLabel :for="urlId">探测 URL <span aria-hidden="true">*</span></FieldLabel>
        <Input
          :id="urlId"
          :model-value="current.url"
          name="lb_config.url"
          type="url"
          required
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          :disabled="props.disabled"
          :aria-invalid="props.invalid"
          :aria-describedby="props.describedBy"
          @update:model-value="update('url', String($event))"
        />
      </Field>

      <div class="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel :for="expectedStatusId">预期状态码 <span aria-hidden="true">*</span></FieldLabel>
          <Input
            :id="expectedStatusId"
            :model-value="current['expected-status']"
            name="lb_config.expected-status"
            type="number"
            min="100"
            max="599"
            step="1"
            required
            :disabled="props.disabled"
            :aria-invalid="props.invalid"
            :aria-describedby="props.describedBy"
            @update:model-value="updateRequiredNumber('expected-status', $event)"
          />
        </Field>
        <Field>
          <FieldLabel :for="intervalId">探测间隔（秒） <span aria-hidden="true">*</span></FieldLabel>
          <Input
            :id="intervalId"
            :model-value="current.interval"
            name="lb_config.interval"
            type="number"
            min="1"
            step="1"
            required
            :disabled="props.disabled"
            :aria-invalid="props.invalid"
            :aria-describedby="props.describedBy"
            @update:model-value="updateRequiredNumber('interval', $event)"
          />
        </Field>
      </div>

      <Field orientation="horizontal">
        <FieldLabel :for="lazyId">Lazy</FieldLabel>
        <Switch
          :id="lazyId"
          :model-value="current.lazy"
          name="lb_config.lazy"
          :disabled="props.disabled"
          :aria-invalid="props.invalid"
          :aria-describedby="props.describedBy"
          @update:model-value="update('lazy', $event)"
        />
      </Field>

      <FieldSet :aria-invalid="props.invalid" :aria-describedby="props.describedBy">
        <FieldLegend variant="label">策略 <span aria-hidden="true">*</span></FieldLegend>
        <div class="flex flex-wrap gap-x-4 gap-y-1">
          <div v-for="value in route.ROUTE_LB_STRATEGY_VALUES" :key="value" class="flex items-center gap-1.5 text-sm">
            <input
              :id="`${strategyId}-${value}`"
              type="radio"
              :name="`${id}-strategy`"
              :value="value"
              :checked="current.strategy === value"
              required
              :disabled="props.disabled"
              class="size-4 accent-primary"
              :aria-invalid="props.invalid"
              :aria-describedby="props.describedBy"
              @change="update('strategy', value)"
            />
            <label :for="`${strategyId}-${value}`" class="flex min-h-11 cursor-pointer items-center font-mono">
              {{ value }}
            </label>
          </div>
        </div>
      </FieldSet>

      <FieldSet :aria-invalid="props.invalid" :aria-describedby="props.describedBy">
        <FieldLegend variant="label">Hash key</FieldLegend>
        <div class="flex flex-wrap gap-x-4 gap-y-1">
          <div
            v-for="value in route.ROUTE_LB_HASH_KEY_VALUES"
            :key="value || 'empty'"
            class="flex items-center gap-1.5 text-sm"
          >
            <input
              :id="`${hashKeyId}-${value || 'empty'}`"
              type="radio"
              :name="`${id}-hash-key`"
              :value="value"
              :checked="current['hash-key'] === value"
              :disabled="props.disabled"
              class="size-4 accent-primary"
              :aria-invalid="props.invalid"
              :aria-describedby="props.describedBy"
              @change="update('hash-key', value)"
            />
            <label
              :for="`${hashKeyId}-${value || 'empty'}`"
              class="flex min-h-11 cursor-pointer items-center font-mono"
            >
              {{ value || "不设置（空字符串）" }}
            </label>
          </div>
        </div>
      </FieldSet>
    </template>
  </div>
</template>
