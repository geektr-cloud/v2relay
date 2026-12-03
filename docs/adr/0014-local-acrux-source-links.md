---
status: accepted
---

# 通过相对 link 消费本机 Acrux 源码

v2relay 使用 `link:../arcux/packages/{acrux,acrux-server,acrux-ui}` 引入 `@acrux/core`、`@acrux/server` 和 `@acrux/ui`，以 sibling 源码作为唯一实现，删除应用内的 `src/lib/acrux` 副本。起始基线为 arcux `6e7a2f9`；后续通用改动由 Arcux 独立提交记录，相对 `link:` 本身不锁定版本。三个包保持 source-only，不增加 `dist` 构建。

## Considered Options

- 保留应用内 Acrux 副本，继续分别演进。
- 等三个包发布 semver 后再按 registry 依赖消费。
- 使用 Git submodule 或复制源码固定版本。
- 使用相对 `link:` 直接消费本机 sibling checkout。

## Consequences

- 本机必须在 `../arcux` 准备指定基线的 checkout，并先在 arcux 根目录执行 `pnpm install`；独立 clone v2relay 或其他目录布局不能直接安装、类型检查和构建。这是有意接受的本地源码集成代价，切换发布依赖时需同步修改 manifest、lockfile、Vite 配置和文档。
- pnpm 使用严格 peer 检查。Vite 显式允许并监听 sibling 源码，同时去重 Hono、Vue、路由、弹窗、VueUse 与 Reka UI 等共享运行时；Tailwind 显式扫描 `@acrux/ui` 源码。Hono 若出现双实例，`.route()` 会误识别子应用的默认错误处理器，使 CRUD 错误绕过根 `ErrorHandler`，因此它是必须去重的运行时，而不只是包体积优化。
- `@acrux/core` 可进入 SPA；`@acrux/server` 只能进入 Worker。当前切片只迁移 core，不引入 Acrux auth，也不迁移现有 UI 组件或 server routes。
- 集合改用 `useCachedCollection` 并显式设置 `maxAge: Infinity`，保留原有排序、resolve 与不自动过期行为。`useHonoApi` 的非 2xx 响应统一抛出 `HonoApiError`，应用层注入 401 处理。
