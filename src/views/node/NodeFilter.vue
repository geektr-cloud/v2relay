<script setup lang="ts">
import { computed, useId } from "vue";
import { Plus, Trash2 } from "@lucide/vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Combobox,
  ComboboxAnchor,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxViewport,
} from "@/components/ui/combobox";
import { useAllTagsStore } from "@/stores/tags";
import { useNodeStore } from "@/stores/nodes";
import SubscriptionSelect from "@/views/subscription/SubscriptionSelect.vue";
import NodeMultiSelect from "@/views/app-config/NodeMultiSelect.vue";
import type { nodeFilter } from "@server/core/nodes";

type Filter = nodeFilter.Filter;
type FilterType = Filter["type"];

const props = withDefaults(defineProps<{ depth?: number; editable?: boolean }>(), { depth: 0, editable: true });
const model = defineModel<Filter>({ required: true });

const depth = computed(() => props.depth);
const editable = computed(() => props.editable);

const filterId = useId();
const typeId = `${filterId}-type`;
const subscriptionId = `${filterId}-subscription`;
const tagId = `${filterId}-tag`;
const protocolId = `${filterId}-protocol`;
const exactId = `${filterId}-name-exact`;
const includeId = `${filterId}-name-include`;
const excludeId = `${filterId}-name-exclude`;
const priceId = `${filterId}-price`;
const nodesId = `${filterId}-nodes`;
const nodesLabelId = `${nodesId}-label`;

const TYPE_LABELS: Record<FilterType, string> = {
  none: "空 (匹配无)",
  all: "全部 (匹配所有)",
  and: "全部满足 (AND)",
  or: "任一满足 (OR)",
  not: "取反 (NOT)",
  subscription: "订阅",
  tag: "标签",
  protocol: "协议",
  name: "名称",
  price: "最大价格",
  nodes: "指定节点",
};

function blankFilter(type: FilterType): Filter {
  switch (type) {
    case "none":
      return { type: "none" };
    case "all":
      return { type: "all" };
    case "and":
      return { type: "and", value: [] };
    case "or":
      return { type: "or", value: [] };
    case "not":
      return { type: "not", value: { type: "none" } };
    case "subscription":
      return { type: "subscription", value: "" };
    case "tag":
      return { type: "tag", value: "" };
    case "protocol":
      return { type: "protocol", value: "" };
    case "name":
      return { type: "name", value: {} };
    case "price":
      return { type: "price", value: 0 };
    case "nodes":
      return { type: "nodes", value: [] };
  }
}

function changeType(next: FilterType) {
  if (next === model.value.type) return;
  model.value = blankFilter(next);
}

// ── and / or helpers ──────────────────────────────────────────────────────────
const groupItems = computed<Filter[]>({
  get: () => (model.value.type === "and" || model.value.type === "or" ? model.value.value : []),
  set: (v) => {
    if (model.value.type === "and" || model.value.type === "or") {
      model.value = { type: model.value.type, value: v };
    }
  },
});

function addGroupItem() {
  groupItems.value = [...groupItems.value, { type: "none" }];
}

function removeGroupItem(i: number) {
  groupItems.value = groupItems.value.filter((_, idx) => idx !== i);
}

function updateGroupItem(i: number, v: Filter) {
  groupItems.value = groupItems.value.map((item, idx) => (idx === i ? v : item));
}

// ── not helpers ───────────────────────────────────────────────────────────────
const notInner = computed<Filter>({
  get: (): Filter => (model.value.type === "not" ? model.value.value : { type: "none" }),
  set: (v: Filter) => {
    if (model.value.type === "not") model.value = { type: "not", value: v };
  },
});

// ── leaf helpers ──────────────────────────────────────────────────────────────
const leafString = computed<string>({
  get: () => {
    const m = model.value;
    if (m.type === "subscription" || m.type === "tag" || m.type === "protocol") return m.value;
    return "";
  },
  set: (v) => {
    const m = model.value;
    if (m.type === "subscription" || m.type === "tag" || m.type === "protocol") {
      model.value = { type: m.type, value: v };
    }
  },
});

const nameValue = computed<{ exact?: string; include?: string; exclude?: string }>({
  get: () => (model.value.type === "name" ? model.value.value : {}),
  set: (v) => {
    if (model.value.type === "name") model.value = { type: "name", value: v };
  },
});

function setNameField(key: "exact" | "include" | "exclude", v: string) {
  const next = { ...nameValue.value };
  if (v) next[key] = v;
  else delete next[key];
  nameValue.value = next;
}

// ── price helpers ─────────────────────────────────────────────────────────────
const priceValue = computed<number>({
  get: () => (model.value.type === "price" ? model.value.value : 0),
  set: (v: number) => {
    if (model.value.type === "price") model.value = { type: "price", value: v };
  },
});

function setPrice(v: string) {
  const n = parseFloat(v);
  priceValue.value = Number.isFinite(n) && n >= 0 ? n : 0;
}

// ── nodes helpers ─────────────────────────────────────────────────────────────
const nodesValue = computed<string[]>({
  get: () => (model.value.type === "nodes" ? model.value.value : []),
  set: (v: string[]) => {
    if (model.value.type === "nodes") model.value = { type: "nodes", value: v };
  },
});

// ── tag / protocol options ────────────────────────────────────────────────────
const allTagsStore = useAllTagsStore();
allTagsStore.ensure();
const tagOptions = computed(() => allTagsStore.tags);

const nodeStore = useNodeStore();
const [nodes] = nodeStore.useAll();
const protocols = computed(() => {
  const set = new Set<string>();
  for (const n of nodes.value) if (n.protocol) set.add(n.protocol);
  return [...set].sort();
});

const indentClass = computed(() => (depth.value > 0 ? "border-l-2 pl-3" : ""));
</script>

<template>
  <div class="flex flex-col gap-2" :class="indentClass">
    <div class="flex items-center gap-2">
      <FieldLabel :for="typeId" class="sr-only">筛选类型</FieldLabel>
      <Select
        :model-value="model.type"
        name="filterType"
        :disabled="!editable"
        @update:model-value="(value) => changeType(value as FilterType)"
      >
        <SelectTrigger :id="typeId" class="w-44" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent :use-portal="false">
          <SelectItem v-for="(label, key) in TYPE_LABELS" :key="key" :value="key">
            {{ label }}
          </SelectItem>
        </SelectContent>
      </Select>

      <!-- subscription -->
      <template v-if="model.type === 'subscription'">
        <FieldLabel :for="subscriptionId" class="sr-only">订阅</FieldLabel>
        <SubscriptionSelect
          :id="subscriptionId"
          v-model="leafString"
          name="subscription"
          size="sm"
          :disabled="!editable"
        />
      </template>

      <!-- tag -->
      <template v-else-if="model.type === 'tag'">
        <FieldLabel :for="tagId" class="sr-only">标签名</FieldLabel>
        <Combobox
          :model-value="leafString"
          :search-term="leafString"
          :disabled="!editable"
          class="flex-1"
          @update:model-value="
            (value: unknown) => (leafString = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? ''))
          "
          @update:search-term="(value: string) => (leafString = value)"
        >
          <ComboboxAnchor class="h-7 w-full">
            <ComboboxInput
              :id="tagId"
              name="tag"
              input-group-class="h-7"
              :disabled="!editable"
              placeholder="标签名"
              autocomplete="off"
            />
          </ComboboxAnchor>
          <ComboboxList>
            <ComboboxEmpty>无匹配标签</ComboboxEmpty>
            <ComboboxViewport>
              <ComboboxItem v-for="tag in tagOptions" :key="tag" :value="tag">
                {{ tag }}
              </ComboboxItem>
            </ComboboxViewport>
          </ComboboxList>
        </Combobox>
      </template>

      <!-- protocol -->
      <template v-else-if="model.type === 'protocol'">
        <FieldLabel :for="protocolId" class="sr-only">协议</FieldLabel>
        <Select v-if="protocols.length" v-model="leafString" name="protocol" :disabled="!editable">
          <SelectTrigger :id="protocolId" class="flex-1" size="sm">
            <SelectValue placeholder="选择协议" />
          </SelectTrigger>
          <SelectContent :use-portal="false">
            <SelectItem v-for="protocol in protocols" :key="protocol" :value="protocol">
              {{ protocol }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Input
          v-else
          :id="protocolId"
          v-model="leafString"
          name="protocol"
          :disabled="!editable"
          placeholder="协议名"
          autocomplete="off"
        />
      </template>
    </div>

    <!-- name -->
    <div v-if="model.type === 'name'" class="grid grid-cols-3 gap-2">
      <Field>
        <FieldLabel :for="exactId">精确匹配</FieldLabel>
        <Input
          :id="exactId"
          :model-value="nameValue.exact ?? ''"
          name="nameExact"
          :disabled="!editable"
          placeholder="exact"
          autocomplete="off"
          @update:model-value="(value) => setNameField('exact', String(value ?? ''))"
        />
      </Field>
      <Field>
        <FieldLabel :for="includeId">包含</FieldLabel>
        <Input
          :id="includeId"
          :model-value="nameValue.include ?? ''"
          name="nameInclude"
          :disabled="!editable"
          placeholder="include"
          autocomplete="off"
          @update:model-value="(value) => setNameField('include', String(value ?? ''))"
        />
      </Field>
      <Field>
        <FieldLabel :for="excludeId">排除</FieldLabel>
        <Input
          :id="excludeId"
          :model-value="nameValue.exclude ?? ''"
          name="nameExclude"
          :disabled="!editable"
          placeholder="exclude"
          autocomplete="off"
          @update:model-value="(value) => setNameField('exclude', String(value ?? ''))"
        />
      </Field>
    </div>

    <!-- price -->
    <div v-if="model.type === 'price'" class="grid grid-cols-1 gap-2">
      <Field>
        <FieldLabel :for="priceId">最大价格 (¥/GiB)</FieldLabel>
        <Input
          :id="priceId"
          type="number"
          name="price"
          min="0"
          step="0.01"
          :model-value="priceValue"
          :disabled="!editable"
          placeholder="0"
          @change="(event: Event) => setPrice((event.target as HTMLInputElement).value)"
        />
      </Field>
    </div>

    <!-- nodes -->
    <Field v-if="model.type === 'nodes'" class="mt-1">
      <FieldLabel :id="nodesLabelId">指定节点</FieldLabel>
      <NodeMultiSelect
        :id="nodesId"
        v-model="nodesValue"
        name="nodes"
        :editable="editable"
        :aria-labelledby="nodesLabelId"
      />
    </Field>

    <!-- not -->
    <div v-if="model.type === 'not'" class="mt-1">
      <NodeFilter
        :model-value="notInner"
        :depth="depth + 1"
        :editable="editable"
        @update:model-value="(v: Filter) => (notInner = v)"
      />
    </div>

    <!-- and / or -->
    <div v-if="model.type === 'and' || model.type === 'or'" class="flex flex-col gap-2">
      <div v-if="groupItems.length === 0" class="text-muted-foreground text-sm">无子规则</div>
      <div v-for="(child, i) in groupItems" :key="i" class="flex items-start gap-2">
        <div class="flex-1">
          <NodeFilter
            :model-value="child"
            :depth="depth + 1"
            :editable="editable"
            @update:model-value="(v: Filter) => updateGroupItem(i, v)"
          />
        </div>
        <Button
          v-if="editable"
          variant="ghost"
          size="icon"
          type="button"
          :aria-label="`删除第 ${i + 1} 个子规则`"
          :title="`删除第 ${i + 1} 个子规则`"
          @click="removeGroupItem(i)"
        >
          <Trash2 class="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <div v-if="editable">
        <Button variant="outline" size="sm" type="button" @click="addGroupItem">
          <Plus class="h-4 w-4" aria-hidden="true" /> 添加子规则
        </Button>
      </div>
    </div>
  </div>
</template>
