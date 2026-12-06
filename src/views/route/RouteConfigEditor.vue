<script setup lang="ts">
import { computed, useId } from "vue";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { route } from "@server/core/routes";

const model = defineModel<route.RouteConfig | null>({ required: true });
const props = withDefaults(defineProps<{ disabled?: boolean; invalid?: boolean; describedBy?: string }>(), {
  disabled: false,
  invalid: false,
  describedBy: undefined,
});

const id = useId();
const typeId = `${id}-type`;
const urlId = `${id}-url`;
const expectedStatusId = `${id}-expected-status`;
const intervalId = `${id}-interval`;
const toleranceId = `${id}-tolerance`;
const lazyId = `${id}-lazy`;

const current = computed<route.RouteConfig>(() => model.value ?? route.DEFAULT_ROUTE_CONFIG);
const lazyValue = computed(() => (current.value.lazy === undefined ? "default" : String(current.value.lazy)));

const update = <K extends keyof route.RouteConfig>(key: K, value: route.RouteConfig[K]) => {
  model.value = { ...current.value, [key]: value };
};

const updateOptionalNumber = (key: "expected-status" | "interval" | "tolerance", value: string | number | null) => {
  const next = { ...current.value };
  const parsed = Number(value);
  if (value === null || value === "" || !Number.isFinite(parsed)) delete next[key];
  else next[key] = parsed;
  model.value = next;
};

const updateLazy = (value: unknown) => {
  const next = { ...current.value };
  if (value === "default") delete next.lazy;
  else next.lazy = value === "true";
  model.value = next;
};
</script>

<template>
  <div class="flex flex-col gap-4 rounded-md border p-4">
    <div class="flex items-center justify-between gap-3">
      <p class="text-sm text-muted-foreground">
        {{ model === null ? "当前使用内置默认配置。" : "当前使用自定义配置。" }}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        :disabled="props.disabled || model === null"
        @click="model = null"
      >
        恢复默认
      </Button>
    </div>

    <FieldSet :aria-invalid="props.invalid" :aria-describedby="props.describedBy">
      <FieldLegend variant="label">代理组类型 <span aria-hidden="true">*</span></FieldLegend>
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        <div v-for="value in route.ROUTE_GROUP_TYPE_VALUES" :key="value" class="flex items-center gap-1.5 text-sm">
          <input
            :id="`${typeId}-${value}`"
            type="radio"
            :name="`${id}-type`"
            :value="value"
            :checked="current.type === value"
            required
            :disabled="props.disabled"
            class="size-4 accent-primary"
            :aria-invalid="props.invalid"
            :aria-describedby="props.describedBy"
            @change="update('type', value)"
          />
          <label :for="`${typeId}-${value}`" class="flex min-h-11 cursor-pointer items-center font-mono">
            {{ value }}
          </label>
        </div>
      </div>
    </FieldSet>

    <Field>
      <FieldLabel :for="urlId">探测 URL <span aria-hidden="true">*</span></FieldLabel>
      <Input
        :id="urlId"
        :model-value="current.url"
        name="config.url"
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

    <div class="grid gap-4 sm:grid-cols-3">
      <Field>
        <FieldLabel :for="expectedStatusId">预期状态码</FieldLabel>
        <Input
          :id="expectedStatusId"
          :model-value="current['expected-status']"
          name="config.expected-status"
          type="number"
          min="100"
          max="599"
          step="1"
          placeholder="204"
          :disabled="props.disabled"
          :aria-invalid="props.invalid"
          :aria-describedby="props.describedBy"
          @update:model-value="updateOptionalNumber('expected-status', $event)"
        />
      </Field>
      <Field>
        <FieldLabel :for="intervalId">探测间隔（秒）</FieldLabel>
        <Input
          :id="intervalId"
          :model-value="current.interval"
          name="config.interval"
          type="number"
          min="1"
          step="1"
          placeholder="300"
          :disabled="props.disabled"
          :aria-invalid="props.invalid"
          :aria-describedby="props.describedBy"
          @update:model-value="updateOptionalNumber('interval', $event)"
        />
      </Field>
      <Field>
        <FieldLabel :for="toleranceId">容差（毫秒）</FieldLabel>
        <Input
          :id="toleranceId"
          :model-value="current.tolerance"
          name="config.tolerance"
          type="number"
          min="0"
          step="1"
          placeholder="50"
          :disabled="props.disabled"
          :aria-invalid="props.invalid"
          :aria-describedby="props.describedBy"
          @update:model-value="updateOptionalNumber('tolerance', $event)"
        />
      </Field>
    </div>
    <FieldDescription>预期状态码、间隔和容差留空时不写入 JSON；容差默认值为 50。</FieldDescription>

    <Field>
      <FieldLabel :for="lazyId">Lazy</FieldLabel>
      <Select :model-value="lazyValue" name="config.lazy" :disabled="props.disabled" @update:model-value="updateLazy">
        <SelectTrigger :id="lazyId" :aria-invalid="props.invalid" :aria-describedby="props.describedBy">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="default">默认（不输出）</SelectItem>
          <SelectItem value="true">启用（true）</SelectItem>
          <SelectItem value="false">停用（false）</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  </div>
</template>
