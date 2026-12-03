---
status: accepted
---

# 共享 Zod Schema 并通过编译期断言对齐 Drizzle Row

每个实体使用同一份 Zod Schema 承担 API 校验、SPA 表单校验和表单初始化，同时用 `assert<Equals<z.infer<...>, typeof table.$inferSelect>>` 对齐 Drizzle 查询行类型。这样无需引入另一套 API Schema 或校验代码生成流程，代价是数据库表与 Zod 字段需要同步维护。

## Considered Options

- 从数据库表自动生成 Zod，消除双写。
- 以 Zod 为数据库模型的上游事实源，再生成数据库类型。
- 前后端分别维护 DTO，或只共享 TypeScript 类型而不共享运行时校验。
- 引入 OpenAPI 等独立接口描述和生成流程。

## Consequences

- `schema.ts` 可由 Worker 和 SPA 共享，但 `index.ts` 不能导出 routes；否则服务端依赖会进入浏览器包。
- 修改字段时必须同步 Drizzle 表、Zod、`newItem` 和 API 变体，编译期断言只是其中一道检查。
- 类似枚举的数据库列保持 `string`，因此 Zod 使用 `refine` 校验值集合，而不是直接缩窄为 `z.enum` 字面量联合。
- 类型对齐不等于运行时数据完全可靠；现有 `z.any()` 字段仍需要逐步收紧。
