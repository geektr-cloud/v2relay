---
status: superseded
---

# 通过相对 link 消费本机 Acrux 源码

> 已由 [ADR-0017](./0017-published-acrux-dependencies.md) 取代；本文保留当时的决策背景。

v2relay 使用 `link:../arcux/packages/{acrux,acrux-auth,acrux-server,acrux-ui}` 引入 `@acrux/core`、`@acrux/auth`、`@acrux/server` 和 `@acrux/ui`，以 sibling 源码作为唯一实现，不保留应用内通用数据层、认证协议或 UI 副本。当前验证基线为 arcux `903f0a9`；后续通用改动由 Arcux 独立提交记录，相对 `link:` 本身不锁定版本。四个包保持 source-only，不增加 `dist` 构建。

## Considered Options

- 保留应用内 Acrux 副本，继续分别演进。
- 等四个包发布 semver 后再按 registry 依赖消费。
- 使用 Git submodule 或复制源码固定版本。
- 使用相对 `link:` 直接消费本机 sibling checkout。

## Consequences

- 本机必须在 `../arcux` 准备指定基线的 checkout，并先在 arcux 根目录执行 `pnpm install`；独立 clone v2relay 或其他目录布局不能直接安装、类型检查和构建。这是有意接受的本地源码集成代价，切换发布依赖时需同步修改 manifest、lockfile、Vite 配置和文档。
- pnpm 使用严格 peer 检查。Vite 显式允许并监听 sibling 源码，同时去重 Hono、Vue、路由、弹窗、VueUse 与 Reka UI 等共享运行时；Tailwind 显式扫描 `@acrux/ui` 和 `@acrux/auth` 的相关源码。Hono 若出现双实例，`.route()` 会误识别子应用的默认错误处理器，使 CRUD 错误绕过根 `ErrorHandler`，因此它是必须去重的运行时，而不只是包体积优化。
- SPA 使用 `@acrux/core` 的集合、表单与 Hono RPC 封装，从 `@acrux/ui/<group>` 和 `@acrux/ui/ui/<primitive>` 导入组件，并从 `@acrux/auth` 获取 Passkey 与 PGP 客户端协议；Worker 使用 `@acrux/server` 的 CRUD、列表和错误工具以及 `@acrux/auth/server` 的认证协议。`@acrux/server` 不得进入浏览器包。管理 CRUD 的范围与例外见 [ADR-0015](./0015-acrux-management-crud.md)。
- 集合使用 `useCachedCollection` 并显式设置 `maxAge: Infinity`，保留排序、resolve 与不自动过期行为。`useHonoApi` 的非 2xx 响应统一抛出 `HonoApiError`，应用层注入 401 处理。
