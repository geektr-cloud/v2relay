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

| 部分               | 职责                                            |
| ------------------ | ----------------------------------------------- |
| `server/`          | Cloudflare Worker、Hono API、领域逻辑和配置生成 |
| `server/schema.ts` | 九张 D1/SQLite 表的 Drizzle 定义                |
| `src/`             | Vue 3 SPA，通过 Hono `AppType` 使用端到端类型   |
| `drizzle/`         | 版本化迁移 SQL 与 snapshot                      |
| `tools/mihomo/`    | 独立 Go module，不属于 Worker 构建              |
| `wrangler.jsonc`   | D1、KV、静态资源和生产域名绑定                  |

生产地址为 <https://v2relay.geektr.cloud>，管理界面使用中文。

## 快速开始

### 环境要求

- Node.js `>=26`
- pnpm
- sibling checkout：`../arcux`，当前验证基线 `475c912`
- Cloudflare 账号及 Wrangler 登录状态（远程部署时需要）

`@acrux/core`、`@acrux/server`、`@acrux/ui` 通过相对 `link:` 使用 sibling 源码，不构建 `dist`。因此 v2relay 目前不能脱离该目录布局独立安装和构建；变更依赖前阅读 [ADR-0014](./docs/adr/0014-local-acrux-source-links.md)。

SPA 从 `@acrux/core` 获取集合、校验与 Hono RPC 能力，从 `@acrux/ui/base`、`display`、`fields`、`page`、`actions` 获取应用组件，从 `@acrux/ui/ui/<primitive>` 获取基础原语。Worker 使用 `@acrux/server`；SPA 不得值导入它或 Worker routes。领域页面与组件保留在 `src/views/`，不维护 Acrux 通用副本或 re-export shim。管理 CRUD 约定与例外见 [ADR-0015](./docs/adr/0015-acrux-management-crud.md)。

需要修改共享实现时，在 `../arcux` 内修改并独立提交，按该仓库规范运行受影响包的 lint、type-check 和现有测试；v2relay 只通过本地源码链接消费。`vite.config.ts` 允许并监听 sibling 源码且去重 Hono 等共享运行时，`src/assets/main.css` 通过 `@source` 扫描 Acrux UI。

### 配置

- 在 `.dev.vars` 中设置本地 Worker 的 `API_TOKEN`；生产环境使用 `pnpm wrangler secret put API_TOKEN`。
- `GITHUB_PROXY` 是 Ruleset 和 StaticFile 拉取时可用的可选代理配置。
- D1、KV 和 ASSETS 绑定以 `wrangler.jsonc` 为准。

不要把 `.env`、`.dev.vars` 或真实 Token 提交到仓库。

### 初始化并启动

```sh
pnpm --dir ../arcux install
pnpm install --strict-peer-dependencies
pnpm peers check
pnpm wrangler d1 migrations apply v2relay --local
```

`drizzle/` 中的完整 baseline 可以初始化空数据库，后续迁移由 `drizzle-kit generate` 生成并提交。已有数据但尚未记录 baseline 的数据库不能直接执行其中的 CREATE TABLE，必须先完成下面的一次性接管。操作约束见 [ADR-0004](./docs/adr/0004-versioned-drizzle-migrations.md)。

### 已有 D1 的一次性 ledger 接管

这只适用于结构已经完整、但 `d1_migrations` 尚无 Drizzle baseline 记录的数据库。它是 Wrangler 迁移账本的一次性接管，不是常规 migrate/apply 流程；全新数据库直接使用上面的 apply，不需要这些步骤。

1. 停止写入并将完整备份保存到仓库外的安全位置：

   ```sh
   pnpm wrangler d1 export v2relay --remote --output /secure/path/v2relay-before-drizzle.sql
   ```

2. 核对九张表的名称、列集合、非空约束、主键、唯一索引和外键目标/动作，这些结构契约必须一致。旧库允许在 JSONB/text、BOOLEAN/integer、DATETIME/text、默认值写法和约束名上与 baseline 存在历史声明差异；出现当前模型之外的列、缺失约束或不同关系时必须先停止接管。不得重建业务表来迁就 baseline：

   ```sh
   pnpm wrangler d1 execute v2relay --remote --command "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name IN ('Provider', 'Subscription', 'Tag', 'Node', 'SystemNotice', 'Ruleset', 'AppConfig', 'Route', 'StaticFile') OR tbl_name IN ('Provider', 'Subscription', 'Tag', 'Node', 'SystemNotice', 'Ruleset', 'AppConfig', 'Route', 'StaticFile') ORDER BY type, name; PRAGMA table_info('Provider'); PRAGMA table_info('Subscription'); PRAGMA table_info('Tag'); PRAGMA table_info('Node'); PRAGMA table_info('SystemNotice'); PRAGMA table_info('Ruleset'); PRAGMA table_info('AppConfig'); PRAGMA table_info('Route'); PRAGMA table_info('StaticFile'); PRAGMA foreign_key_list('Subscription'); PRAGMA foreign_key_list('Node');"
   ```

3. 备份和核对完成后，仅写入精确的 baseline 账本记录。**不能在此之前运行 baseline apply：**

   ```sh
   pnpm wrangler d1 execute v2relay --remote --command "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL); INSERT OR IGNORE INTO d1_migrations (name) VALUES ('20261203103341_baseline/migration.sql');"
   ```

4. 确认账本接管完成，必须看到无待应用迁移：

   ```sh
   pnpm wrangler d1 migrations list v2relay --remote
   ```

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
pnpm test:worker
```

`pnpm test:worker` 默认先构建，再启动真实 Worker 做本地 HTTP smoke。已有新构建时可用 `SKIP_BUILD=1 pnpm test:worker` 跳过重复构建。脚本使用独立临时 D1/KV 状态和只监听 `127.0.0.1` 的本地文件 fixture，不依赖现有本地数据库，也不访问远程 Cloudflare 资源。脚本自身不读取或打印 `.env` / `.dev.vars`，固定测试密码仅通过 Wrangler `--var` 注入；结束时清理进程和临时状态，失败时仅保留脱敏日志。

`pnpm lint` 会执行 ESLint `--fix` 和 Prettier 写入，不是只读检查。

部署前先应用远程迁移。已有库必须先完成上述一次性 ledger 接管；接管前不得直接 apply 完整 baseline。常规后续迁移流程为：

```sh
pnpm wrangler d1 migrations apply v2relay --remote
pnpm deploy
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

- [ ] 将后台管理员登录迁移到 Passkey；尚未实施，不改变公开订阅 Token 模型。
