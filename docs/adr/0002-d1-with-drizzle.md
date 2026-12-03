---
status: accepted
---

# 持久层采用 D1/SQLite 与 Drizzle

项目的实体关系、查询和类型集成由 D1/SQLite 上的 Drizzle 承担，Worker 通过 D1 绑定使用模块级客户端。表结构集中在 `server/schema.ts`，路由使用类型化查询构建器，避免拼接不受约束的 SQL 字符串。

## Considered Options

- 直接使用 D1 SQL API。
- 使用外部 PostgreSQL 或 MySQL，放弃 D1 绑定。
- 使用其他支持 D1 的轻量数据访问层。

## Consequences

- Drizzle 运行时依赖与 D1 绑定都工作在 Worker 环境中。
- `@server/db` 是统一的数据库入口；前端只能通过 client-safe 领域 Schema 获取类型，不能导入该模块。
- D1 多语句写入使用原子 `db.batch`，不依赖交互式事务；KV 和外部 fetch 必须留在 batch 外。
- JSON 列以 TEXT 存储并由 Drizzle 映射为结构化值，时间列保留 ISO 字符串契约。
- SQLite 的迁移能力限制仍会影响 Schema 演进，尤其是列默认值和表重建。
