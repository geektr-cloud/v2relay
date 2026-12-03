---
status: accepted
---

# 管理 CRUD 采用 Acrux 标准集合与路由

Provider、Subscription、Tag、Node、Ruleset、AppConfig、Route 和 StaticFile 的管理 CRUD 使用 `@acrux/server` 的路由工厂与 `@acrux/core` 的 cached collection、表单和 Hono RPC 封装。页面复用 `@acrux/ui` 的 page、actions、display、fields、base 组件组及基础原语，应用不再维护通用组件或数据层副本。

标准资源以 UUID `id` 唯一定位，不提供 id-or-name 或按名称写入。写端点成功时返回 `200` 和完整 JSON 行，不另用 `201`/`204`；create schema 省略数据库管理的 `id` 等字段，upsert 以空或缺省 `id` 表示创建。cached collection 显式使用 `maxAge: Infinity`，通过写后就地更新和显式 reload 更新，不引入隐式过期。Node 列表保留全量聚合：服务端批量附带完整 Subscription，供前端筛选、展示和编辑使用。

## Considered Options

- 每个实体继续手写 CRUD、集合和页面状态。
- 把所有领域动作与公开分发端点强行纳入同一 CRUD 模板。
- 管理 CRUD 采用 Acrux 标准，非 CRUD 行为保留显式路由。

## Consequences

- 客户端必须保存并回传资源 ID；名称仍可展示和过滤，但不再是定位或变更凭据。
- 全量内存集合和永久缓存简化本地筛选与跨视图复用，代价是首次加载和内存随记录数增长；需要分页或新鲜度策略时必须另行决策，不能沿用本约定。
- `status`、`content`、订阅同步、Ruleset parsed、Route preview、Token 轮换，以及公开 `/sub/:token`、`/files/*` 等不是标准 CRUD。它们继续按各自输入、响应、缓存和副作用实现；SystemNotice 的读取/删除与认证路由也不补造完整 CRUD。
- 例外端点仍复用共享参数校验、`HttpErr` 与错误协议。标准 CRUD 不吞并 KV、远程 fetch、配置渲染或公开 capability URL 的领域语义。
