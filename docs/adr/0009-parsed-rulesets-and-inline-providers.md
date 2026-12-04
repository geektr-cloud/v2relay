---
status: accepted
---

# 规则集解析副本与按 Policy 编译 Inline Rule Provider

Ruleset 先解析并保存为 classical、domain、ipcidr 三类规则快照，生成 AppConfig 时按 Route 顺序处理，并合并连续相同 Policy 的规则。domain 和 ipcidr 编译为内联 rule-provider 并通过 `RULE-SET` 引用，classical 规则直接输出；这样生成时通常无需访问规则上游，客户端也不必再拉取多份远程规则。

普通 Parsed Copy cache miss 会先尝试从对应 Raw 内容重建；仍缺失、损坏或不可用时，管理预览与公开 `/sub` 统一返回脱敏 503，不交付缺规则的降级 YAML，也不回退旧发布产物。

## Considered Options

- 每次生成配置都重新拉取并解析上游。
- 输出远程 rule-provider URL，由 mihomo 在运行时拉取。
- 在规则解析副本之上再缓存完整渲染后的 Clash 配置，而不是用渲染缓存替代 Parsed Copy。
- 原样透传所有规则，不做类型分类、去重或降级。

## Consequences

- 输出依赖解析副本的新鲜度，并可能大于仅引用远程规则的配置。Parsed Copy 的身份同时覆盖来源指纹、Raw 内容哈希、实际 Parsed 内容哈希与 parser 版本，避免“新 Raw + 旧 Parsed”并发误命中。
- 只合并连续相同 Policy；同一 Policy 被其他 Policy 隔开时可能生成多个 rule-provider，并会重复输出规则，不进行全局分组去重。
- 转换是有损的：不能表示为 rule-provider payload 的规则不会被降级，domain/ipcidr 的附加参数也可能丢失。
- Route 内联 MATCH 和上游 Ruleset 的 MATCH 都可以作为终端规则输出。Parsed Copy v2 显式序列化 `match` 并纳入内容哈希，避免 miss/hit 在同一发布指纹下产生不同 YAML；旧 v1 副本不继承这一语义，必须按版本失配重建。
- 坏 Ruleset 不再被静默跳过；可用性让位于配置完整性。诊断日志只包含 Ruleset ID 和安全类别，不暴露上游 URL 或原始异常，503 与旧 YAML 均不进入公开缓存。
- AppConfig 在每次产物命中前仍验证全部 Parsed Copy；产物键包含实际 Parsed 内容哈希，因而不需要独立 TTL 来绕过 Parsed 过期。重新验证得到相同内容时可复用正文和 ETag，依赖在编译期间变化则不发布该次结果。
- 修改渲染缓存或重验证流程时，同时阅读 [ADR-0012](./0012-clash-revalidation-protocol.md)。
