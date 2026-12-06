<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useDragAndDrop } from "@formkit/drag-and-drop/vue";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { useRouteStore } from "@/stores/routes";
import { moveRouteRef, type RouteRefMoveDirection } from "./route-ref-list";

const props = withDefaults(defineProps<{ modelValue: string[]; editable?: boolean }>(), { editable: true });
const emit = defineEmits<{ "update:modelValue": [value: string[]] }>();

const { useAll } = useRouteStore();
const [routes] = useAll();
const routeById = computed(() => new Map(routes.value.map((r) => [r.id, r])));

const positionAnnouncement = ref("");
const routeLabel = (id: string) => routeById.value.get(id)?.name || id;
const announcePosition = async (id: string, position: number, total: number, previousPosition: number) => {
  const direction = position < previousPosition ? "上移" : "下移";
  positionAnnouncement.value = "";
  await nextTick();
  positionAnnouncement.value = `${routeLabel(id)} 已${direction}，现在第 ${position + 1} 位，共 ${total} 项。`;
};

const [parent, values] = useDragAndDrop<string>([...props.modelValue], {
  dragHandle: ".drag-handle",
  onSort: ({ previousPosition, position, values: sorted }) => {
    if (previousPosition === position) return;
    const id = sorted[position];
    if (id !== undefined) void announcePosition(id, position, sorted.length, previousPosition);
  },
});

const sameSeq = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

watch(
  values,
  (v) => {
    if (sameSeq(v, props.modelValue)) return;
    emit("update:modelValue", [...v]);
  },
  { deep: true },
);

watch(
  () => props.modelValue,
  (v) => {
    if (sameSeq(v, values.value)) return;
    values.value = [...v];
  },
);

const removeAt = (idx: number) => {
  const next = [...values.value];
  next.splice(idx, 1);
  emit("update:modelValue", next);
};

const moveAt = async (index: number, direction: RouteRefMoveDirection, event: MouseEvent) => {
  const next = moveRouteRef(values.value, index, direction);
  const id = values.value[index];
  if (!next || id === undefined) return;

  const control = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
  const row = control?.closest("[data-route-ref-row]");
  const target = index + direction;
  emit("update:modelValue", next);
  await nextTick();

  row?.scrollIntoView({ block: "nearest", inline: "nearest" });
  const reachedBoundary = direction === -1 ? target === 0 : target === next.length - 1;
  const focusDirection = reachedBoundary ? (direction === -1 ? "down" : "up") : direction === -1 ? "up" : "down";
  const nextControl = row?.querySelector<HTMLButtonElement>(`[data-route-move="${focusDirection}"]`);
  (nextControl ?? control)?.focus({ preventScroll: true });
  await announcePosition(id, target, next.length, index);
};

const open = ref(false);
const search = ref("");
const available = computed(() => {
  const set = new Set(values.value);
  return routes.value.filter((r) => !set.has(r.id));
});
const filtered = computed(() => {
  const term = search.value.toLowerCase();
  if (!term) return available.value;
  return available.value.filter((r) => `${r.id} ${r.name}`.toLowerCase().includes(term));
});
const addOne = (id: string) => {
  emit("update:modelValue", [...values.value, id]);
  open.value = false;
};
</script>

<template>
  <div class="flex flex-col gap-1">
    <div ref="parent" class="flex flex-col gap-1">
      <div
        v-for="(id, i) in values"
        :key="id"
        data-route-ref-row
        class="flex items-center gap-2 rounded-none border border-input bg-muted/40 px-2 py-1 text-xs"
      >
        <GripVertical v-if="editable" class="drag-handle size-3.5 shrink-0 text-muted-foreground cursor-grab" />
        <Badge variant="outline" class="text-xs">
          {{ routeById.get(id)?.name || id.slice(0, 8) }}
        </Badge>
        <span class="text-muted-foreground"
          >{{ routeById.get(id)?.outbound
          }}<template v-if="routeById.get(id)?.overrideName"> [{{ routeById.get(id)?.overrideName }}]</template></span
        >
        <span class="flex-1"></span>
        <div v-if="editable" class="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            data-route-move="up"
            class="h-6 w-6"
            :disabled="i === 0"
            :aria-label="`上移路由 ${routeLabel(id)}`"
            :title="`上移路由 ${routeLabel(id)}`"
            @click="moveAt(i, -1, $event)"
          >
            <ArrowUp aria-hidden="true" class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            data-route-move="down"
            class="h-6 w-6"
            :disabled="i === values.length - 1"
            :aria-label="`下移路由 ${routeLabel(id)}`"
            :title="`下移路由 ${routeLabel(id)}`"
            @click="moveAt(i, 1, $event)"
          >
            <ArrowDown aria-hidden="true" class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            class="h-6 w-6 text-destructive"
            :aria-label="`移除路由 ${routeLabel(id)}`"
            :title="`移除路由 ${routeLabel(id)}`"
            @click="removeAt(i)"
          >
            <Trash2 aria-hidden="true" class="size-3.5" />
          </Button>
        </div>
      </div>
      <p v-if="!values.length" class="text-xs text-muted-foreground px-2 py-1">未选择路由</p>
    </div>
    <p role="status" aria-atomic="true" class="sr-only">{{ positionAnnouncement }}</p>
    <Popover v-if="editable" v-model:open="open">
      <PopoverTrigger as-child>
        <Button variant="ghost" size="sm" class="h-6 self-start text-xs"> <Plus class="size-3.5" /> 添加路由 </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" class="w-80 max-h-80 flex flex-col">
        <Input v-model="search" class="h-6 text-xs" placeholder="搜索路由..." aria-label="搜索路由" />
        <div class="overflow-y-auto flex-1 -mx-1 mt-1">
          <button
            v-for="r in filtered"
            :key="r.id"
            type="button"
            class="flex flex-col items-start gap-0 w-full px-1 py-1 rounded-none hover:bg-accent text-left"
            @click="addOne(r.id)"
          >
            <span class="text-xs truncate">{{ r.name }}</span>
            <span class="text-xs text-muted-foreground truncate">
              {{ r.outbound }}<template v-if="r.overrideName"> [{{ r.overrideName }}]</template> ·
              {{ r.rulesets.length }} 规则集
            </span>
          </button>
          <p v-if="!filtered.length" class="text-xs text-muted-foreground px-1 py-2">无可添加路由</p>
        </div>
      </PopoverContent>
    </Popover>
  </div>
</template>
