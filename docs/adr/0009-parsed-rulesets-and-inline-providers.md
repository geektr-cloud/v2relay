---
status: accepted
---

# 规则集解析副本与按 Policy 编译 Inline Rule Provider

Ruleset 先解析并保存为 classical、domain、ipcidr 三类规则快照，生成 AppConfig 时按 Route 顺序处理，并合并连续相同 Policy 的规则。domain 和 ipcidr 编译为内联 rule-provider 并通过 `RULE-SET` 引用，classical 规则直接输出；这样生成时通常无需访问规则上游，客户端也不必再拉取多份远程规则。

单个无法获取或解析的 Ruleset 会被跳过，而不是让整份订阅生成失败。

## Considered Options

- 每次生成配置都重新拉取并解析上游。
- 输出远程 rule-provider URL，由 mihomo 在运行时拉取。
- 缓存完整渲染后的 Clash 配置，而不是规则解析副本。
- 原样透传所有规则，不做类型分类、去重或降级。

## Consequences

- 输出依赖解析副本的新鲜度，并可能大于仅引用远程规则的配置。
- 只合并连续相同 Policy；同一 Policy 被其他 Policy 隔开时可能生成多个 rule-provider，并会重复输出规则，不进行全局分组去重。
- 转换是有损的：不能表示为 rule-provider payload 的规则不会被降级，domain/ipcidr 的附加参数也可能丢失。
- Route 内联 MATCH 可以作为终端规则输出，但上游 Ruleset 的 MATCH 经 Parsed Copy JSON 往返后会丢失；这是已知缺陷，不是需要保留的设计目标。
- 坏 Ruleset 的容错提高了可用性，也意味着生成结果可能缺少规则，必须让该情况可观察。
- 修改渲染缓存或重验证流程时，同时阅读 [ADR-0012](./0012-clash-revalidation-protocol.md)。
