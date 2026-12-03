---
status: accepted
---

# AppConfig 当前仅生成 Clash 配置

AppConfig 已移除历史上的 `clash/v2ray` 类型分派，公开订阅和预览都直接使用 Clash adapter。这样消除了界面声称支持 V2Ray、实际请求只能失败的假能力；Adapter 接口仍作为扩展缝保留，但不代表已经注册其他输出类型。

## Considered Options

- 保留 `type` 字段和 adapter registry，等待其他格式实现。
- 为不同输出格式建立不同 AppConfig 实体。
- 完全删除 Adapter 接口，固化单一实现。

## Consequences

- 当前完整配置输出只有 Clash/mihomo，文档和 UI 不应宣称存在 V2Ray 或 sing-box AppConfig。
- 恢复多格式支持需要重新设计数据库字段、API、编辑器和分派逻辑，而非只新增一个类。
- 协议编解码器仍可提供 V2Ray 单节点输出，这与完整 AppConfig 输出边界不同，见 [ADR-0005](./0005-protocol-intermediate-representation.md)。
