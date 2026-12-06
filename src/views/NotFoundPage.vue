<script setup lang="ts">
import { RouterLink } from "vue-router";
import { PageEntry } from "@/components/acrux-ui/page";
import { Button } from "@/components/ui/button";
</script>

<template>
  <PageEntry title="页面不存在" description="当前链接没有匹配的页面，可能已失效或输入有误。" class="max-w-2xl">
    <Button as-child>
      <RouterLink to="/">返回提供商</RouterLink>
    </Button>
  </PageEntry>
</template>
