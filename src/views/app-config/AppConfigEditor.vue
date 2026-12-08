<script setup lang="ts">
import { computed, useId } from "vue";
import { FormShell } from "@/components/acrux-ui/actions";
import { CopyTag, defineAsyncView } from "@/components/acrux-ui/display";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAppConfigStore } from "@/stores/app-configs";
import NodeFilter from "@/views/node/NodeFilter.vue";
import RoutesConfig from "./RoutesConfig.vue";

const props = defineProps<{ id: string | undefined }>();
const emit = defineEmits<{ (e: "close"): void }>();

const id = computed(() => props.id);
const { useUpsert } = useAppConfigStore();
const [form, issues, status, submit] = useUpsert(id);

const MonacoYamlEditor = defineAsyncView(() => import("./MonacoYamlEditor.vue"), {
  loadingText: "正在加载 YAML 编辑器…",
  errorText: "加载 YAML 编辑器失败",
  retryLabel: "重新加载编辑器",
});

const editorOptions = {
  fontSize: 12,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  wordWrap: "on" as const,
  tabSize: 2,
  scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
};

const formId = useId();
const nameId = `${formId}-name`;
const nameDescriptionId = `${nameId}-description`;
const nameErrorId = `${nameId}-error`;
const overrideNameId = `${formId}-override-name`;
const overrideNameDescriptionId = `${overrideNameId}-description`;
const overrideNameErrorId = `${overrideNameId}-error`;
const nodeFilterId = `${formId}-node-filter`;
const nodeFilterLabelId = `${nodeFilterId}-label`;
const nodeFilterDescriptionId = `${nodeFilterId}-description`;
const nodeFilterErrorId = `${nodeFilterId}-error`;
const keepNoResolveId = `${formId}-keep-no-resolve`;
const keepNoResolveDescriptionId = `${keepNoResolveId}-description`;
const keepNoResolveErrorId = `${keepNoResolveId}-error`;
const templateId = `${formId}-template`;
const templateLabelId = `${templateId}-label`;
const templateDescriptionId = `${templateId}-description`;
const templateErrorId = `${templateId}-error`;
const configId = `${formId}-config`;
const configLabelId = `${configId}-label`;
const configErrorId = `${configId}-error`;

const nameErrors = computed(() => issues.errors("name"));
const overrideNameErrors = computed(() => issues.errors("overrideName"));
const nodeFilterErrors = computed(() => issues.errors("nodeFilter"));
const keepNoResolveErrors = computed(() => issues.errors("keepNoResolve"));
const templateErrors = computed(() => issues.errors("template"));
const configErrors = computed(() => issues.errors("config"));
</script>

<template>
  <FormShell
    :title="id ? '编辑配置' : '新建配置'"
    :status="status"
    :validate="issues.validate"
    :submit="submit"
    class="max-w-2xl"
    @close="emit('close')"
  >
    <FieldDescription v-if="id">
      <CopyTag :value="id" variant="raw" copy-label="复制配置 ID" />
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
        placeholder="配置名称"
        :aria-invalid="nameErrors.length > 0"
        :aria-describedby="nameErrors.length > 0 ? `${nameDescriptionId} ${nameErrorId}` : nameDescriptionId"
        @input="issues.ingore('name')"
      />
      <FieldDescription :id="nameDescriptionId">名称唯一，长度为 1–64 个字符。</FieldDescription>
      <FieldError :id="nameErrorId" :errors="nameErrors" />
    </Field>
    <Field :data-invalid="overrideNameErrors.length > 0">
      <FieldLabel :for="overrideNameId">展示名称</FieldLabel>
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
      <FieldDescription :id="overrideNameDescriptionId">
        非空时优先用于订阅文件名和 Clash 导入链接的 name 参数，最多 64 个字符。
      </FieldDescription>
      <FieldError :id="overrideNameErrorId" :errors="overrideNameErrors" />
    </Field>
    <FieldSet :id="nodeFilterId" name="nodeFilter" :data-invalid="nodeFilterErrors.length > 0">
      <FieldLegend :id="nodeFilterLabelId" variant="label">节点筛选</FieldLegend>
      <FieldDescription :id="nodeFilterDescriptionId">
        非 none 时，生成订阅前会先用此筛选缩小节点池；各路由的 filter 在其结果上再次筛选。
      </FieldDescription>
      <NodeFilter
        v-model="form.nodeFilter"
        :aria-labelledby="nodeFilterLabelId"
        :aria-invalid="nodeFilterErrors.length > 0"
        :aria-describedby="nodeFilterErrors.length > 0 ? nodeFilterErrorId : nodeFilterDescriptionId"
        :tabindex="nodeFilterErrors.length > 0 ? -1 : undefined"
        @update:model-value="issues.ingore('nodeFilter')"
      />
      <FieldError :id="nodeFilterErrorId" :errors="nodeFilterErrors" />
    </FieldSet>
    <Field orientation="horizontal" class="border px-3 py-5" :data-invalid="keepNoResolveErrors.length > 0">
      <div class="flex flex-col gap-1">
        <FieldLabel :for="keepNoResolveId">保留 no-resolve</FieldLabel>
        <FieldDescription :id="keepNoResolveDescriptionId">
          关闭（默认）时，生成订阅会删除所有规则的 no-resolve。
        </FieldDescription>
        <FieldError :id="keepNoResolveErrorId" :errors="keepNoResolveErrors" />
      </div>
      <Switch
        :id="keepNoResolveId"
        v-model="form.keepNoResolve"
        name="keepNoResolve"
        :aria-invalid="keepNoResolveErrors.length > 0"
        :aria-describedby="keepNoResolveErrors.length > 0 ? keepNoResolveErrorId : keepNoResolveDescriptionId"
        @update:model-value="issues.ingore('keepNoResolve')"
      />
    </Field>
    <FieldSet :id="templateId" name="template" :data-invalid="templateErrors.length > 0">
      <FieldLegend :id="templateLabelId" variant="label">模板</FieldLegend>
      <FieldDescription :id="templateDescriptionId">
        YAML — 渲染时与 proxies / proxy-groups / rules 合并。
      </FieldDescription>
      <div class="h-60 border border-input">
        <MonacoYamlEditor
          v-model:value="form.template"
          language="yaml"
          theme="vs-dark"
          :options="editorOptions"
          height="100%"
          :aria-labelledby="templateLabelId"
          :aria-invalid="templateErrors.length > 0"
          :aria-describedby="templateErrors.length > 0 ? templateErrorId : templateDescriptionId"
          @update:value="issues.ingore('template')"
        />
      </div>
      <FieldError :id="templateErrorId" :errors="templateErrors" />
    </FieldSet>
    <FieldSet :id="configId" name="config" :data-invalid="configErrors.length > 0">
      <FieldLegend :id="configLabelId" variant="label">配置</FieldLegend>
      <RoutesConfig
        v-model="form.config"
        :aria-labelledby="configLabelId"
        :aria-invalid="configErrors.length > 0"
        :aria-describedby="configErrors.length > 0 ? configErrorId : undefined"
        :tabindex="configErrors.length > 0 ? -1 : undefined"
        @update:model-value="issues.ingore('config')"
      />
      <FieldError :id="configErrorId" :errors="configErrors" />
    </FieldSet>
  </FormShell>
</template>
