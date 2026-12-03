---
status: accepted
---

# 自研协议中间表示与编解码注册表

项目把不同代理协议解析为统一的中间表示，并由各协议编解码器负责 URL、Clash 和 V2Ray 单节点输出。这样同步、节点复制和不同输出路径可以复用同一模型，并把单条坏节点的解析失败隔离在该条目内。

## Considered Options

- 把解析完全交给 mihomo 或 V2Ray。
- 引入第三方协议解析库。
- 只保存原始订阅文本或 Clash proxy object，不建立统一中间表示。

## Consequences

- 当前注册表覆盖 Shadowsocks、SSR、VMess、VLESS 和 AnyTLS；新增协议需要实现完整编解码及测试，而非只添加一个枚举值。
- 协议覆盖、边角兼容性和往返测试由本仓库长期维护。
- 单节点 `toV2Ray()` 能力不代表 AppConfig 支持完整 V2Ray 配置；后者由 [ADR-0011](./0011-clash-only-app-configs.md) 单独约束。
- 单条解析失败可以跳过，但这也意味着同步结果可能少于上游原始条目。YAML 路径可以产生 SystemNotice，nodelist 路径目前会静默跳过失败条目，这是已知的可观察性缺口。
