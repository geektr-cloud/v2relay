---
status: accepted
---

# AppConfig 当前仅生成 Clash 配置

AppConfig 已移除历史上的 `clash/v2ray` 类型分派，公开订阅和管理预览都在加载 AppConfig 后进入统一的 Clash 发布 module。这样消除了界面声称支持 V2Ray、实际请求只能失败的假能力；发布 module 内聚 displayName、快照加载、Route 编译与响应输出，不再保留只有单一实现的通用 Adapter 接口。

## Considered Options

- 保留 `type` 字段和 adapter registry，等待其他格式实现。
- 为不同输出格式建立不同 AppConfig 实体。
- 完全删除 Adapter 接口，固化单一实现。

## Consequences

- 当前完整配置输出只有 Clash/mihomo，文档和 UI 不应宣称存在 V2Ray 或 sing-box AppConfig。
- 恢复多格式支持需要重新设计数据库字段、API、编辑器和发布分派，而非只新增一个类或实现接口。
- D1 快照访问和 Clash/RuleAggregator 是发布 module 的内部实现；测试可使用内存快照，不向路由暴露存储适配器或第二种输出格式。
- 协议编解码器仍可提供 V2Ray 单节点输出，这与完整 AppConfig 输出边界不同，见 [ADR-0005](./0005-protocol-intermediate-representation.md)。
