---
status: accepted
---

# 持久层采用 D1/SQLite 与 Prisma Cloudflare Runtime

项目的实体关系、事务和类型集成由 D1/SQLite 上的 Prisma 承担，Worker 通过 `PrismaD1` 使用模块级单例。选择这一组合是为了复用 Prisma 的数据模型、关系操作、事务和类型生成能力，而不是直接在所有路由中拼写 D1 SQL。

## Considered Options

- 直接使用 D1 SQL API。
- 使用外部 PostgreSQL 或 MySQL，放弃 D1 绑定。
- 使用其他支持 D1 的轻量数据访问层。

## Consequences

- Prisma Cloudflare runtime 和 D1 adapter 是运行时依赖，数据库访问也绑定到 Worker 环境。
- `pnpm prisma generate` 是类型检查和构建的实际前置步骤；生成目录不入库。
- DTO、JSON 类型和运行时客户端必须一起生成，手改 DTO 会造成类型与运行时行为不一致。
- SQLite 的迁移能力限制会影响 Schema 演进，尤其是列默认值修改。
- 数据访问统一经过 `@server/db`，避免不同请求路径创建不一致的客户端。
