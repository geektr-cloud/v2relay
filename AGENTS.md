# AGENTS.md

## 项目入口

v2relay 是单个 Cloudflare Worker 中的 Vue 3 SPA、Hono API 与公开分发服务，使用 D1/SQLite、Drizzle 和 KV。产品概念以 [GLOSSARY.md](./GLOSSARY.md) 为准；修改架构前阅读 [docs/adr/](./docs/adr/) 中相关决策，使用或部署方法见 [README.md](./README.md)。

## 验证

- 包管理器使用 pnpm；实际脚本和运行时版本以 `package.json` 为准。
- Acrux 通过 npm 的 `@geektr.cloud/acrux-*` source-only 包与 shadcn-vue registry 消费，见 README 和 ADR-0017。依赖变更使用 `pnpm install --strict-peer-dependencies` 和 `pnpm peers check` 验证；不恢复 sibling link、`src/lib/acrux` 副本或 shim。
- 修改代码后运行 `pnpm test:run` 和 `pnpm type-check`；交付构建前运行 `pnpm build`。
- `pnpm lint` 会写入 ESLint 修复和 Prettier 格式化结果，运行后检查完整 diff；只读检查使用 `pnpm exec eslint ./src ./server` 和 `pnpm exec prettier --check ./src ./server`。
- 测试位于现有 `*.test.ts` 文件及 `vitest.config.ts` 声明的范围；协议、规则和数据库行为变更应补充相邻测试或本地 D1 验证。

## Drizzle 与实体 Schema

按以下顺序修改，避免数据库结构和 API 类型不一致：

1. 修改 `server/schema.ts`。
2. 修改对应 `server/core/<entity>/schema.ts`：字段、基础对象和 API 变体，保留 `assert<Equals<...>>` 对齐检查；有写表单时同步 `newItem`。
3. 运行 `pnpm exec drizzle-kit generate --name <change>`，审查生成的 SQL 和 snapshot。
4. 用 `pnpm wrangler d1 migrations apply v2relay --local` 应用本地迁移；涉及表重建或数据转换时用独立 `--persist-to` 先验证。
5. 运行 `pnpm type-check`，再执行相关测试。

约束：

- `worker-configuration.d.ts` 只能通过 `wrangler types` 更新；Drizzle snapshot 不手改。
- `drizzle/` 中的 SQL 与 snapshot 全部提交 Git，常规工作流不使用 push/pull。
- 完整 baseline 只直接应用于空数据库。已有数据库首次接入时，核对结构后将 baseline 记录为已应用，绝不能重复执行 CREATE TABLE。
- SQLite 修改列默认值时，按“新表 → 复制并转换数据 → 替换表 → 重建索引”处理，不得丢数据。重建 `Node` 表时还必须重建 `NodeSetVersion_node_insert`、`NodeSetVersion_node_update`、`NodeSetVersion_node_delete` 三个触发器，并用本地 D1 查询 `sqlite_master` 及实际写入验证 NodeSet 代次；Drizzle snapshot 不跟踪触发器。
- 类似枚举的列仍是 `string`；使用 `z.string().refine(...)` 和单独导出的常量，避免 `z.enum(...)` 破坏类型断言。新代码使用 `z.uuid()`。

## 模块边界

每个实体沿用 `server/core/<entity>/` 的三层结构，参考 `server/core/nodes/`：

- `schema.ts`：Zod、Drizzle row 类型断言和聚合类型；有写表单时再提供 `newItem`。
- `routes.ts`：Worker 专用 Hono 路由，可导入 `@server/db`。
- `index.ts`：只导出 client-safe Schema 或纯函数，不导出 routes。

SPA 可以从 client-safe barrel 值导入 Schema；不得把 `@server/db`、`@server/index` 或任何 routes 作为值导入前端，避免将 `cloudflare:workers` 打入浏览器包。前端通过 Hono `AppType` 获取 API 类型。

新代码通过 `@server/core/<entity>` 获取领域类型。数据库访问统一使用 `@server/db` 的模块级 Drizzle 客户端。新增实体时同时接入 Worker 路由、Pinia store 和页面；管理 CRUD 的标准、ID/响应约定及非 CRUD 例外以 ADR-0015 和相邻 routes 为准。

## 前端

- 集合和表单逻辑复用 `@geektr.cloud/acrux-core`，store 模式参考 `src/stores/nodes.ts`，不要恢复 `src/lib/acrux` 副本或 shim，也不要绕过共享校验和 Hono RPC 封装另建平行的数据层。cached 集合必须显式设置 `maxAge`，当前管理集合使用 `Infinity`。
- SPA 只值导入 client-safe 的 `@geektr.cloud/acrux-core` 与 `@geektr.cloud/acrux-auth`；`@geektr.cloud/acrux-server` 和 `@geektr.cloud/acrux-auth/server` 仅供 Worker。npm UI、Acrux Auth 与本地 registry 组件均由宿主 Tailwind `@source` 扫描。
- 标签选择使用 `useAllTagsStore`，同时覆盖注册 Tag 与 Node 上的隐式标签。
- UI 从 registry 写入的 `@/components/acrux-ui/{base,display,fields,page,actions}` 和 `@/components/ui/<primitive>` 导入。升级时重新 add 对应 registry 组并人工合并本地修改，不改写组件内部的相对 import；`src/views/` 中只保留领域组件，路由与实际参数以 `src/router/index.ts` 为准。
- 401 统一复用 `src/utils/api.ts` 的共享 handler：`useHonoApi` 由启动时的 interceptor 接入，`rpc()` 和 raw fetch 分别使用共享封装；非 JSON 或文本响应不要交给 JSON helper。

## 关键不变量

- 公开 `/sub` 和 `/files` 路由必须位于 SPA fallback 之前；管理 API 与公开分发凭据保持隔离。
- Passkey Session、Management API Token 与 Subscription Token 是三种独立凭据。自动化 Bearer 不得管理自身、Passkey 或安全 Setting，失效 Bearer 不得回退到 Session；不恢复 `API_TOKEN` 或用户名密码登录。
- 订阅同步先在原子 D1 `db.batch` 中整体替换 Node，再写 KV。每条 SQL 不超过 100 个绑定参数；空数组不生成空 INSERT。整体替换会覆盖节点上的本地修改；修改该流程前阅读 [ADR-0006](./docs/adr/0006-materialized-subscription-nodes.md)。
- 多语句 D1 写入使用 `db.batch`，不使用交互式事务；外部 KV/fetch 不放进 batch。
- 订阅、规则和静态文件的缓存新鲜度不同，不要统一 TTL 或刷新参数；修改前阅读 [ADR-0007](./docs/adr/0007-resource-specific-kv-freshness.md)。
- 规则编译是有损转换，且上游 Ruleset 的 MATCH 经 parsed copy 丢失是已知缺陷；不要把它当作兼容契约。详见 [ADR-0009](./docs/adr/0009-parsed-rulesets-and-inline-providers.md)。
- 输出大节点或规则数组时使用循环追加，避免 spread 触发 V8 参数数量上限。
- ETag 在完整生成配置后计算，HEAD/304 只节省带宽，不节省生成成本；跨组件协议见 [ADR-0012](./docs/adr/0012-clash-revalidation-protocol.md)。

## Companion

`tools/mihomo/` 是独立 Go module，不参与 Worker 构建。修改该工具时使用其 README 和 Go module 中的实际命令，并同时检查它与公开 Clash 重验证协议的兼容性。

完成 Drizzle Schema 修改时，每个受影响实体都必须对应到 Zod/API 类型、迁移和验证结果，有写表单时还包括 `newItem`；只读实体不补写接口，纯校验变更不伪造迁移。改变现行架构决策时同步更新相关 ADR，而不是只改代码。
