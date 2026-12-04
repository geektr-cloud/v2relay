---
status: accepted
---

# KV 缓存按资源采用不同新鲜度模型

项目使用 KV 替代先前的 Cache API 包装来保存上游正文及元数据，但不为所有资源强行采用统一 TTL。Subscription 是无 TTL 的稳定快照，依靠显式刷新或手工上传更新；Ruleset 及其 Parsed Copy 定期过期并支持按年龄重拉；StaticFile 使用逐资源过期时间和 SHA-256 元数据。

## Considered Options

- 继续使用 `caches.default`。
- 每次访问都请求上游，不持久缓存。
- 使用 R2 保存正文，KV 只保存元数据。
- 所有资源采用同一 TTL 和强制刷新接口。

## Consequences

- Subscription 优先保证快照稳定，上游变化不会仅因时间经过而自动进入缓存。
- Ruleset 的过期机制避免上游已经删除的规则永久残留；StaticFile 调用者可用 SHA-256 避免重复下载正文。
- Ruleset 原始缓存与 Parsed Copy 携带来源指纹，本地来源变化会使副本失效；任何原始内容强制刷新也会删除旧 Parsed Copy，下一次发布按需重建。旧副本没有指纹时按 miss 处理，不需要 D1 迁移。
- 相似资源具有不同的 `force_reload`、`max_age` 和手工上传语义，调用者不能假设它们可互换。显式 POST 同步/刷新动作复用这些语义，不把资源统一成一种 CRUD 或缓存接口。
- 上游读取分别设置字节上限并统一使用 30 秒超时：StaticFile 32 MiB、Subscription 16 MiB、Ruleset 8 MiB。超限、超时和读取失败不得覆盖已有 D1/KV 数据；同资源回源使用失败后清理的 singleflight，但这些可靠性约束不改变上述新鲜度模型。
- 同一 KV namespace 使用带资源前缀的键；修改键或元数据格式时，需要同时处理原始正文、解析副本和公开读取端点。
