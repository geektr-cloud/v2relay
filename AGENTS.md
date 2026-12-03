# AGENTS.md

## 项目入口

v2relay 是单个 Cloudflare Worker 中的 Vue 3 SPA、Hono API 与公开分发服务，使用 D1/SQLite、Prisma 和 KV。产品概念以 [GLOSSARY.md](./GLOSSARY.md) 为准；修改架构前阅读 [docs/adr/](./docs/adr/) 中相关决策，使用或部署方法见 [README.md](./README.md)。

## 验证

- 包管理器使用 pnpm；实际脚本和运行时版本以 `package.json` 为准。
- 修改代码后运行 `pnpm test:run` 和 `pnpm type-check`；交付构建前运行 `pnpm build`。
- `pnpm lint` 会写入 ESLint 修复和 Prettier 格式化结果，运行后检查完整 diff。
- 测试位于现有 `*.test.ts` 文件及 `vitest.config.ts` 声明的范围；协议和规则行为变更应补充相邻测试。

## Prisma 与实体 Schema

按以下顺序修改，避免生成类型和运行时客户端不一致：

1. 修改 `prisma/schema.prisma`。
2. 运行 `pnpm prisma generate`，同时刷新 DTO 和运行时客户端。
3. 修改对应 `server/core/<entity>/schema.ts`：字段、基础对象和 API 变体，保留 `assert<Equals<...>>` 对齐检查；有写表单时同步 `newItem`。
4. 手写顺序编号的增量 SQL，并用 `pnpm wrangler d1 execute v2relay --local --file=...` 应用本地迁移。
5. 运行 `pnpm type-check`，再执行相关测试。

约束：

- `server/generated/prisma/**` 和 `worker-configuration.d.ts` 只能通过各自生成命令更新。
- 部署前单独应用远程 D1 迁移；`prisma/migrations/` 中除历史基线外的增量 SQL 默认被 Git 忽略，不要强制加入提交，在提交正文列出新文件名。
- Prisma 7 使用 `--to-schema` 和 `--from-schema`。`--from-empty --to-schema ... --script` 生成全量 Schema，不是增量迁移。
- SQLite 修改列默认值时，按“新表 → 复制并转换数据 → 替换表 → 重建索引”处理。
- Prisma DTO 中类似枚举的列仍是 `string`；使用 `z.string().refine(...)` 和单独导出的常量，避免 `z.enum(...)` 破坏类型断言。新代码使用 `z.uuid()`。

## 模块边界

每个实体沿用 `server/core/<entity>/` 的三层结构，参考 `server/core/nodes/`：

- `schema.ts`：Zod、Prisma 类型断言和聚合类型；有写表单时再提供 `newItem`。
- `routes.ts`：Worker 专用 Hono 路由，可导入 `@server/db`。
- `index.ts`：只导出 client-safe Schema 或纯函数，不导出 routes。

SPA 可以从 client-safe barrel 值导入 Schema；不得把 `@server/db`、`@server/index` 或任何 routes 作为值导入前端，避免将 `cloudflare:workers` 打入浏览器包。前端通过 Hono `AppType` 获取 API 类型。

新代码通过 `@server/core/<entity>` 获取领域类型。`src/stores/nodes.ts` 和 `src/views/subscription/SubscriptionList.vue` 中直接导入 Prisma DTO 是待清理的遗留例外，不应继续扩散。

数据库访问统一使用 `@server/db` 的模块级 Prisma 客户端。新增实体时同时接入 Worker 路由、Pinia store 和页面；六端点 CRUD 是默认模板，不是现有实体的完整 API 清单，具体行为以相邻 routes 为准。

## 前端

- 集合和表单逻辑复用 `src/lib/acrux/`，store 模式参考 `src/stores/nodes.ts`，不要绕过共享校验和 Hono RPC 封装另建平行的数据层。
- 标签选择使用 `useAllTagsStore`，同时覆盖注册 Tag 与 Node 上的隐式标签。
- UI 复用 `src/components/ui/` 和 Field 组件族；路由与实际参数以 `src/router/index.ts` 为准。
- 401 处理并非所有请求路径的全局保证：使用 `rpc()` 或直接 `useHonoApi` 前，先核对调用链。

## 关键不变量

- 公开 `/sub` 和 `/files` 路由必须位于 SPA fallback 之前；管理 API 与公开分发凭据保持隔离。
- 订阅同步先在 D1 事务中整体替换 Node，再写 KV。整体替换会覆盖节点上的本地修改；修改该流程前阅读 [ADR-0006](./docs/adr/0006-materialized-subscription-nodes.md)。
- 订阅、规则和静态文件的缓存新鲜度不同，不要统一 TTL 或刷新参数；修改前阅读 [ADR-0007](./docs/adr/0007-resource-specific-kv-freshness.md)。
- 规则编译是有损转换，且上游 Ruleset 的 MATCH 经 parsed copy 丢失是已知缺陷；不要把它当作兼容契约。详见 [ADR-0009](./docs/adr/0009-parsed-rulesets-and-inline-providers.md)。
- 输出大节点或规则数组时使用循环追加，避免 spread 触发 V8 参数数量上限。
- ETag 在完整生成配置后计算，HEAD/304 只节省带宽，不节省生成成本；跨组件协议见 [ADR-0012](./docs/adr/0012-clash-revalidation-protocol.md)。

## Companion

`tools/mihomo/` 是独立 Go module，不参与 Worker 构建。修改该工具时使用其 README 和 Go module 中的实际命令，并同时检查它与公开 Clash 重验证协议的兼容性。

完成 Prisma Schema 修改时，每个受影响实体都必须对应到生成物、Zod/API 类型、迁移和验证结果，有写表单时还包括 `newItem`；只读实体不补写接口，纯校验变更不伪造迁移。改变现行架构决策时同步更新相关 ADR，而不是只改代码。
