---
status: accepted
---

# 版本化 Drizzle migrations 作为部署事实源

数据库结构变更通过 `drizzle-kit generate` 从 `server/schema.ts` 生成。每个迁移目录包含 `migration.sql` 和对应 snapshot，完整提交 Git；Wrangler 通过 nested `migrations_pattern` 发现并应用这些 SQL。常规工作流只使用 generate 与 `wrangler d1 migrations apply`，不使用直接修改数据库结构的 push/pull 流程。

首个迁移是覆盖当前九张表的完整 baseline。只有空数据库可以直接应用 baseline；已有数据库必须完成下述一次性账本接管，不能再执行其中的 CREATE TABLE。

## 已有库的一次性 ledger 接管

这是 Wrangler `d1_migrations` 账本的一次性初始化，不是常规 migrate/apply 流程。必须按顺序执行：

1. 停止写入，将完整备份保存到仓库外的安全位置：

   ```sh
   pnpm wrangler d1 export v2relay --remote --output /secure/path/v2relay-before-drizzle.sql
   ```

2. 核对 Provider、Subscription、Tag、Node、SystemNotice、Ruleset、AppConfig、Route、StaticFile 九张表。逐一检查 `PRAGMA table_info`，并通过 `sqlite_master` 核对约束和索引；Subscription、Node 还需检查 `PRAGMA foreign_key_list`。列集合、非空约束、主键、唯一索引和外键目标/动作必须一致。可使用：

   ```sh
   pnpm wrangler d1 execute v2relay --remote --command "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name IN ('Provider', 'Subscription', 'Tag', 'Node', 'SystemNotice', 'Ruleset', 'AppConfig', 'Route', 'StaticFile') OR tbl_name IN ('Provider', 'Subscription', 'Tag', 'Node', 'SystemNotice', 'Ruleset', 'AppConfig', 'Route', 'StaticFile') ORDER BY type, name; PRAGMA table_info('Provider'); PRAGMA table_info('Subscription'); PRAGMA table_info('Tag'); PRAGMA table_info('Node'); PRAGMA table_info('SystemNotice'); PRAGMA table_info('Ruleset'); PRAGMA table_info('AppConfig'); PRAGMA table_info('Route'); PRAGMA table_info('StaticFile'); PRAGMA foreign_key_list('Subscription'); PRAGMA foreign_key_list('Node');"
   ```

   旧库允许在 JSONB/text、BOOLEAN/integer、DATETIME/text、默认值写法和约束名上保留历史声明差异；出现当前模型之外的列、缺失约束或不同关系时停止接管。不得删除、重建或转换已有业务表来迁就 baseline。

3. 备份和结构核对完成后，只写入精确的 baseline 记录。此步骤之前不能运行 baseline apply：

   ```sh
   pnpm wrangler d1 execute v2relay --remote --command "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL); INSERT OR IGNORE INTO d1_migrations (name) VALUES ('20261203103341_baseline/migration.sql');"
   ```

4. 确认 baseline 不再待应用；后续增量出现在待应用列表中是预期行为。按常规流程应用后续迁移，最后确认无待应用迁移，才可恢复常规部署：

   ```sh
   pnpm wrangler d1 migrations list v2relay --remote
   pnpm wrangler d1 migrations apply v2relay --remote
   pnpm wrangler d1 migrations list v2relay --remote
   ```

## Considered Options

- 手写 SQL 并把迁移作为仓库外的部署工件。
- 每次从当前表结构生成全量 SQL，只维护 baseline，不维护增量。
- 使用 ORM 直接连接数据库并隐式修改表结构。

## Consequences

- 克隆仓库即可审计并按顺序恢复全部后续迁移，snapshot 与 SQL 必须一起保留。
- 生成后必须审查 SQL，并用隔离的本地 D1 验证；已有数据的环境不能通过重建表来迁就基线。
- 一次性接管只写 Wrangler ledger，不执行 baseline SQL；后续结构变更才使用标准 apply 流程。
- 历史声明类型、默认值写法和约束名可能与 baseline 不同；未来触发 SQLite 表重建时会按 Drizzle Schema 规范化这些声明，因此每个重建迁移都必须单独审查默认值和关系。
- 单实例停机应用迁移，不为滚动发布维持跨版本兼容；任何迁移仍不得丢失已有数据。
- `wrangler.jsonc` 同时配置 `migrations_dir: "drizzle"` 和 `migrations_pattern: "drizzle/*/migration.sql"`，记录名包含相对迁移目录。
