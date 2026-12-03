# v2relay

v2relay 是一个部署在 Cloudflare Workers 上的代理订阅管理与分发服务。单个 Worker 同时提供 Vue 3 管理界面、Hono JSON API，以及供客户端直接访问的订阅和文件端点。

项目以 **Provider → Subscription → Node** 管理代理节点，再通过 Tag、Ruleset、Route 和 AppConfig 筛选节点、聚合规则并生成 Clash/mihomo 配置。

## 功能

- 同步远程订阅，也支持手工维护订阅内容。
- 解析 Shadowsocks、SSR、VMess、VLESS 和 AnyTLS 节点，并提供统一管理界面。
- 使用标签、协议、名称、订阅来源等条件筛选节点。
- 聚合远程或内联规则集，按目标策略生成 Clash 配置。
- 使用 KV 缓存订阅、规则和静态文件，并支持订阅 Token 轮换。
- 提供独立的 [v2relay-mihomo](./tools/mihomo/README.md) 工具，轮询并热加载配置。

当前 AppConfig 只生成完整 Clash 配置；单节点的 V2Ray 输出能力不等于支持完整 V2Ray 订阅。

## 架构

| 部分             | 职责                                            |
| ---------------- | ----------------------------------------------- |
| `server/`        | Cloudflare Worker、Hono API、领域逻辑和配置生成 |
| `src/`           | Vue 3 SPA，通过 Hono `AppType` 使用端到端类型   |
| `prisma/`        | Prisma 数据模型与手工维护的 D1/SQLite 迁移      |
| `tools/mihomo/`  | 独立 Go module，不属于 Worker 构建              |
| `wrangler.jsonc` | D1、KV、静态资源和生产域名绑定                  |

生产地址为 <https://v2relay.geektr.cloud>，管理界面使用中文。

## 快速开始

### 环境要求

- Node.js `^20.19` 或 `>=22.12`
- pnpm
- Cloudflare 账号及 Wrangler 登录状态（远程部署时需要）

### 配置

- 在 `.env` 中设置 Prisma CLI 使用的 `DATABASE_URL`。
- 在 `.dev.vars` 中设置本地 Worker 的 `API_TOKEN`；生产环境使用 `pnpm wrangler secret put API_TOKEN`。
- `GITHUB_PROXY` 是 Ruleset 和 StaticFile 拉取时可用的可选代理配置。
- D1、KV 和 ASSETS 绑定以 `wrangler.jsonc` 为准。

不要把 `.env`、`.dev.vars` 或真实 Token 提交到仓库。

### 初始化并启动

```sh
pnpm install
pnpm prisma generate
```

准备本地 D1，按顺序应用部署者保存的迁移。先将 `<file>` 替换为实际部署工件文件名，再执行：

```sh
pnpm wrangler d1 execute v2relay --local --file=prisma/migrations/<file>.sql
```

仓库中的 `0001_init.sql` 是历史基线，不能单独重建当前数据库；全新环境需要维护者提供经过验证的初始化和增量 SQL。Prisma 的 `--from-empty` 输出仅用于 DDL 参考，当前版本生成的 JSON 默认值可能不能直接由 SQLite 执行，不能替代这套迁移工件。原因和操作约束见 [ADR-0004](./docs/adr/0004-handwritten-deployment-migrations.md)。

启动开发环境：

```sh
pnpm dev
```

`pnpm dev` 通过 Cloudflare Vite 插件运行真实 Worker 和本地 D1，不是独立的 Vite 前端加 Node API。

## 验证、构建与部署

```sh
pnpm test:run
pnpm type-check
pnpm build
```

`pnpm lint` 会执行 ESLint `--fix` 和 Prettier 写入，不是只读检查。

部署前先应用远程迁移，再执行：

```sh
pnpm deploy
```

远程迁移命令如下，文件名替换为实际部署工件：

```sh
pnpm wrangler d1 execute v2relay --remote --file=prisma/migrations/<file>.sql
```

## 访问与安全

- 后台当前是单管理员模式，用户名为 `root`，密码使用 `API_TOKEN`。
- 除 `/api/auth/*` 外，管理 API 需要签名 Cookie。
- `GET /sub/:token` 使用 AppConfig 独立的订阅 Token，不暴露管理员密码；轮换 Token 后旧 URL 失效。
- `GET /files/*` 和 `GET /files/*/sha256` 无需后台登录，只凭文件 ID 或名称访问。StaticFile 不应存放私密内容。
- 订阅 Token 会出现在 URL、二维码和客户端配置中，应按可分享的访问凭据管理。

## 文档

- [AGENTS.md](./AGENTS.md)：编码 Agent 的操作约束与验证流程。
- [GLOSSARY.md](./GLOSSARY.md)：项目领域术语。
- [docs/adr/](./docs/adr/)：架构决策记录。
- [v2relay-mihomo](./tools/mihomo/README.md)：配套工具的安装、运行与发布说明。

## TODO

- [ ] 将数据访问层从 Prisma 迁移到 Drizzle；尚未实施，迁移策略需随方案重新评估。
- [ ] 将后台管理员登录迁移到 Passkey；尚未实施，不改变公开订阅 Token 模型。
