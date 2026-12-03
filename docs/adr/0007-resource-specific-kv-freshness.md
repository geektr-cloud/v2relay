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
- 相似资源具有不同的 `force_reload`、`max_age` 和手工上传语义，调用者不能假设它们可互换。
- 同一 KV namespace 使用带资源前缀的键；修改键或元数据格式时，需要同时处理原始正文、解析副本和公开读取端点。
