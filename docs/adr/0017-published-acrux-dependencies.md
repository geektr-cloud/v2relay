---
status: accepted
---

# 通过 npm 与 shadcn-vue registry 消费 Acrux

v2relay 不再要求 `../arcux` sibling checkout。Core、Server 和 Auth 使用 npm 上带版本的 `@geektr.cloud/acrux-*` source-only 包；全部 Vue UI 通过 shadcn-vue registry 写入 `src/components/acrux-ui/` 和 `src/components/ui/`，成为可审查、可合并的应用源码。当前验证版本为 `0.5.0`。

## Considered Options

- 继续使用相对 `link:` 和 sibling 源码监听。
- 所有能力都只从 npm UI 包导入，不保留可编辑组件副本。
- Core、Server、Auth 使用 npm，UI 只使用 registry 副本。
- 数据层、认证协议和 npm 运行时包使用 semver，全部 Vue UI（包括 AuthLogin 与 PubKeyClient）使用 registry 副本。

## Consequences

- 独立 clone v2relay 后即可通过 pnpm 安装、类型检查和构建，不再需要 Arcux 目录布局，也不构建或寻找 Acrux `dist`。
- SPA 从 `@geektr.cloud/acrux-core` 与 `@geektr.cloud/acrux-auth` 获取 client-safe 能力；Worker 使用 `@geektr.cloud/acrux-server` 和 `@geektr.cloud/acrux-auth/server`。Server 与 Worker routes 不得进入浏览器包。
- 宿主页面从 `@/components/acrux-ui/<group>` 和 `@/components/ui/<primitive>` 导入组件。registry 组件升级通过重新 add 对应组并人工合并 diff 完成，不改写组件内部的相对 import，也不增加 re-export shim。
- npm 的 `@geektr.cloud/acrux-auth` 只提供认证协议、session、transport/helper 和共享类型；AuthLogin、PubKeyClient 及其 UI 类型从 `@/components/acrux-ui/auth` 导入。Tailwind 只扫描本地 registry UI，不扫描 npm Auth 源码。
- Vite 不再允许或监听 sibling 源码，但继续去重 Hono、Vue、路由、弹窗、VueUse 与 Reka UI 等共享运行时，避免 npm Auth、registry UI 与宿主之间出现重复实例。
- 本决策取代 [ADR-0014](./0014-local-acrux-source-links.md)；管理 CRUD 的实体和端点边界仍由 [ADR-0015](./0015-acrux-management-crud.md) 定义。
