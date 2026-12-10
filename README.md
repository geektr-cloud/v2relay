# v2relay

v2relay 是一个部署在 Cloudflare Workers 上的代理订阅管理与分发服务。单个 Worker 同时提供 Vue 3 管理界面、Hono JSON API，以及供客户端直接访问的订阅和文件端点。

项目以 **Provider → Subscription → Node** 管理订阅来源，也支持不属于 Subscription 的自建 Node；再通过 Tag、Ruleset、Route 和 AppConfig 筛选节点、聚合规则并生成 Clash/mihomo 配置。

## 功能

- 同步远程订阅，也支持手工维护订阅内容。
- 解析 Shadowsocks、SSR、VMess、VLESS 和 AnyTLS 节点，并提供统一管理界面。
- 使用标签、协议、名称、订阅来源等条件筛选节点。
- 聚合远程或内联规则集，按目标策略生成 Clash 配置。
- Subscription 与 Ruleset 使用 gzip R2 快照和 Cache API，StaticFile 使用 Cache API；AppConfig 按完整依赖指纹复用发布产物，并支持订阅 Token 轮换。
- 使用 GitHub OpenPGP 证明登记 Passkey，并提供可轮换、可启停的管理 API Token。
- 提供独立的 [v2relay-mihomo](./tools/mihomo/README.md) 工具，轮询并热加载配置。

当前 AppConfig 只生成完整 Clash 配置；单节点的 V2Ray 输出能力不等于支持完整 V2Ray 订阅。

## 架构

| 部分               | 职责                                            |
| ------------------ | ----------------------------------------------- |
| `server/`          | Cloudflare Worker、Hono API、领域逻辑和配置生成 |
| `server/schema.ts` | 十一张 D1/SQLite 表的 Drizzle 定义              |
| `src/`             | Vue 3 SPA，通过 Hono `AppType` 使用端到端类型   |
| `drizzle/`         | 版本化迁移 SQL 与 snapshot                      |
| `tools/mihomo/`    | 独立 Go module，不属于 Worker 构建              |
| `wrangler.jsonc`   | D1、R2、迁移用 KV、静态资源和生产域名绑定       |

生产地址为 <https://v2relay.geektr.cloud>，管理界面使用中文。

## 快速开始

### 环境要求

- Node.js `>=26`
- pnpm
- Cloudflare 账号及 Wrangler 登录状态（远程部署时需要）

Acrux 的 Core、Server 和 Auth 使用 npm 上已发布的 `@geektr.cloud/acrux-*` source-only 包，当前验证版本为 `0.5.0`，由宿主 Vite 与 TypeScript 工具链直接编译，不需要 `dist`。全部 Vue UI（包括 AuthLogin 与 PubKeyClient）通过 shadcn-vue registry 写入 `src/components/acrux-ui/` 与 `src/components/ui/`。安装和升级边界见 [ADR-0017](./docs/adr/0017-published-acrux-dependencies.md)。

SPA 从 `@geektr.cloud/acrux-core` 获取集合、校验与 Hono RPC 能力，从 `@geektr.cloud/acrux-auth` 获取 Passkey 与 PGP 客户端协议，从 `@/components/acrux-ui/{base,display,fields,page,actions,auth}` 和 `@/components/ui/<primitive>` 获取组件。Worker 使用 `@geektr.cloud/acrux-server` 和 `@geektr.cloud/acrux-auth/server`；SPA 不得值导入 Server 或 Worker routes。领域页面与组件保留在 `src/views/`，不维护数据层副本或 re-export shim。管理 CRUD 约定与例外见 [ADR-0015](./docs/adr/0015-acrux-management-crud.md)。

registry 组件升级时重新 add 对应组并人工合并本地修改，不改写组件内部的相对 import。`vite.config.ts` 继续去重 Hono 等共享运行时；`src/assets/main.css` 通过 `@source` 扫描本地 registry 组件（包括 `acrux-ui/auth`）。

### 配置

- 本地可复制 `.dev.vars.example` 为 `.dev.vars`，按需修改 `PUBLIC_ORIGIN` 和可选的 `GITHUB_PROXY`。
- `PUBLIC_ORIGIN` 决定 WebAuthn RP ID 与同源检查；生产值是 `https://v2relay.geektr.cloud`。
- `INITIAL_PUBLIC_KEY=github:geektheripper` 是 Passkey 登记的 OpenPGP 公钥来源，不是 GitHub OAuth 配置。
- D1、R2、迁移用 KV 和 ASSETS 绑定以 `wrangler.jsonc` 为准。管理 Session secret 自动保存在 D1 内部 Setting 中，不需要环境变量。

不要把 `.env`、`.dev.vars` 或真实 Token 提交到仓库。

### 初始化并启动

```sh
cp .dev.vars.example .dev.vars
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

4. 确认 baseline 不再待应用。当前 `global-settings` 等后续增量仍应正常出现在待应用列表中；按常规流程应用它们，再确认无待应用迁移：

   ```sh
   pnpm wrangler d1 migrations list v2relay --remote
   pnpm wrangler d1 migrations apply v2relay --remote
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

`pnpm test:worker` 默认先构建，再启动真实 Worker 做本地 HTTP smoke，包括临时 OpenPGP key 验签、Passkey credential 与 metadata 持久化、幂等重试和冲突。已有新构建时可用 `SKIP_BUILD=1 pnpm test:worker` 跳过重复构建。脚本使用独立临时 D1/KV/R2 状态和只监听 `127.0.0.1` 的本地文件 fixture，不依赖现有本地数据库，也不访问远程 Cloudflare 资源。脚本自身不读取或打印 `.env` / `.dev.vars`，固定测试 Session secret 仅用于隔离 D1 和本地签名 Session；OpenPGP 私钥只在隔离进程与父进程间通过管道传递，不写私钥文件。结束时清理进程和临时状态，失败时仅保留脱敏日志。

`pnpm lint` 会执行 ESLint `--fix` 和 Prettier 写入，不是只读检查。

部署前先应用远程迁移。已有库必须先完成上述一次性 ledger 接管；接管前不得直接 apply 完整 baseline。首次启用 R2 缓存时，在维护窗口停止管理写入，创建 bucket 并执行手工缓存迁移；dry-run 只统计对象，`--remote --apply` 才会复制 Subscription/Ruleset 的 gzip blob 并删除 StaticFile 旧 KV。复制类 KV 会保留以便审计，不会清空 namespace：

```sh
pnpm wrangler d1 migrations apply v2relay --remote
pnpm wrangler r2 bucket create v2relay
node scripts/migrate-cache-storage.mjs --remote
node scripts/migrate-cache-storage.mjs --remote --apply
pnpm deploy
```

bucket 创建只需执行一次；已有 bucket 时跳过该命令。迁移后不再运行时读写 KV，StaticFile 只使用 Cache API。不要对生产环境直接执行本地验证命令。

## 访问与安全

- 后台没有用户、账户或共享登录密码。Passkey 用于浏览器管理登录，首次和后续登记都需要 `github:geektheripper` 所发布 OpenPGP 公钥对应的私钥证明。
- 自动化请求使用 `Authorization: Bearer <management-api-token>`。设置页可以生成、轮换和启停单个管理 API Token；完整 Token 只在生成或轮换时显示一次。
- 管理 API Token 可调用业务管理 API，但不能管理自身、Passkey 或安全 Setting；这些操作需要有效 Passkey Session。
- `GET /sub/:token` 使用 AppConfig 独立的订阅 Token，不暴露管理凭据；轮换 Token 后旧 URL 失效。
- `GET /files/*` 和 `GET /files/*/sha256` 无需后台登录，只凭文件 ID 或名称访问。StaticFile 不应存放私密内容。
- 订阅 Token 会出现在 URL、二维码和客户端配置中，应按可分享的访问凭据管理。

## 文档

- [AGENTS.md](./AGENTS.md)：编码 Agent 的操作约束与验证流程。
- [GLOSSARY.md](./GLOSSARY.md)：项目领域术语。
- [docs/adr/](./docs/adr/)：架构决策记录。
- [v2relay-mihomo](./tools/mihomo/README.md)：配套工具的安装、运行与发布说明。
