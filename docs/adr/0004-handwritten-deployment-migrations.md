---
status: accepted
---

# 手写迁移作为默认不入库的部署工件

当前数据层不维护一套由 Prisma Migrate 管理的长期仓库内迁移历史。增量 SQL 由开发者手写、手工编号并直接用 Wrangler 应用到本地或远程 D1，默认作为部署者保存的工件而不提交 Git；这样避免继续为过渡中的 Prisma 数据层建设迁移状态管理。

Prisma 7 项目中没有 `migration_lock.toml`，`--from-migrations` 无法承担当前自动差分流程，这是操作约束，而不是该决策的唯一动因。

## Considered Options

- 使用 Prisma Migrate 的状态机并版本化全部迁移。
- 保留手写 SQL，但把所有增量文件提交 Git。
- 每次从当前 Prisma Schema 生成全量 SQL，只维护基线，不维护增量。

## Consequences

- Git 中历史跟踪的 `0001_init.sql` 是例外，而且它不能独立重建当前数据库。
- 新环境只能获得部署者保存的完整增量集，或由维护者制作并验证可执行的全量初始化 SQL；仅克隆仓库不足以恢复某次部署的迁移历史。
- 迁移的审计性、跨环境执行顺序和备份由部署者负责。
- 新迁移默认被 `prisma/migrations/.gitignore` 忽略；提交正文必须列出文件名，部署前还需显式应用远程 D1。
- `migrate diff --from-empty --to-schema ... --script` 只用于 DDL 参考，不能当作增量迁移生成器。当前 Prisma 输出可能包含未按 SQLite 字符串字面量引用的 JSON 默认值，必须人工校验和修正，不能直接当作可执行初始化 SQL。
