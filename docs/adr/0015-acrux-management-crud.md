---
status: accepted
---

# 管理 CRUD 采用 Acrux 标准集合与路由

Provider、Subscription、Tag、Node、Ruleset、AppConfig、Route 和 StaticFile 的管理 CRUD 使用 `@geektr.cloud/acrux-server` 的路由工厂与 `@geektr.cloud/acrux-core` 的 cached collection、表单和 Hono RPC 封装。页面复用 registry 写入 `src/components/acrux-ui/` 的 page、actions、display、fields、base 组件组及 `src/components/ui/` 基础原语；应用不维护通用数据层副本，UI 副本的升级与合并边界见 ADR-0017。

标准资源以 UUID `id` 唯一定位，不提供 id-or-name 或按名称写入。写端点成功时返回 `200` 和完整 JSON 行，不另用 `201`/`204`；create schema 省略数据库管理的 `id` 等字段，upsert 以空或缺省 `id` 表示创建。cached collection 显式使用 `maxAge: Infinity`，通过写后就地更新和显式 reload 更新，不引入隐式过期。Node 列表保留全量聚合：服务端批量附带可空 Subscription，供前端筛选、展示和编辑使用；`null` 表示自建 Node。节点管理的来源 Tab 和每页 50 条分页是这份全量集合的纯视图投影，不改变 API 响应，也不截断节点选择器和 NodeFilter 使用的候选池。

## Considered Options

- 每个实体继续手写 CRUD、集合和页面状态。
- 把所有领域动作与公开分发端点强行纳入同一 CRUD 模板。
- 管理 CRUD 采用 Acrux 标准，非 CRUD 行为保留显式路由。

## Consequences

- 客户端必须保存并回传资源 ID；名称仍可展示和过滤，但不再是定位或变更凭据。
- 全量内存集合和永久缓存简化本地筛选与跨视图复用，代价是首次加载和内存随记录数增长；当前节点分页只限制管理表格渲染，不解决全量加载成本。未来若改为服务端分页或引入新鲜度策略，必须另行决策并迁移所有全量消费者，不能沿用本约定。
- `status`、`content`、订阅同步、Ruleset parsed、Route preview、Token 轮换，以及公开 `/sub/:token`、`/files/*` 等不是标准 CRUD。它们继续按各自输入、响应、缓存和副作用实现；SystemNotice 的读取/删除与认证路由也不补造完整 CRUD。
- SPA 通过 `POST /api/subscriptions/:id/sync`（`forceReload` 缺省为 `false`）、`POST /api/rulesets/:id/refresh` 和 `POST /api/static-files/:id/refresh` 执行同步或强制刷新。旧 GET 为 Bearer 自动化保持兼容；Session 调用可能物化 Node 或强制刷新的旧 GET 时同样要求显式同源 Origin，不能利用 `GET` 绕过写策略。
- 例外端点仍复用共享参数校验、`HttpErr` 与错误协议。标准 CRUD 不吞并 KV、远程 fetch、配置渲染或公开 capability URL 的领域语义。
- 服务端发布代次不能依赖 CRUD after-hook 的事后删除。NodeSet 版本由 D1 触发器与业务写原子推进；Ruleset 的 Raw/Parsed 版本由对应 Manager 维护，订阅物化继续复用同一 Node 写单元。SPA 的 `maxAge: Infinity` 与服务端发布缓存是独立语义。
