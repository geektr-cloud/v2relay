---
status: accepted
---

# 订阅原始内容与物化 Node 分层存储

订阅同步同时维护两类事实：原始正文写入 KV，解析后的 Node 写入 D1，以支持独立筛选、定价、聚合和配置生成。Node 使用由 Subscription ID 与协议 URL 生成的确定性 UUIDv5，并在一次原子 D1 `db.batch` 中整体删除再分块插入该订阅的节点，随后才覆盖 KV 正文。

## Considered Options

- 每次生成配置时临时解析原始订阅，不维护 Node 表。
- 使用独立异步任务生成 Node。
- 按节点 diff/update，而非整体替换。
- 只在 KV 保存原始订阅，不建立关系数据。

## Consequences

- 确定性 ID 让重复同步产生稳定身份，但整体 delete/create 仍会重建记录并覆盖本地修改，不等于保留手工编辑的 upsert。
- D1 batch 失败会回滚整组删除和插入，并阻止 KV 覆盖，避免“旧 Node + 新正文”这一方向的半写状态。
- 每条 INSERT 分块后不得超过 D1 的 100 个绑定参数；空节点数组仍执行删除，但不构造空 INSERT。
- D1 成功而 KV 失败时仍可能出现“新 Node + 旧正文”；跨 D1/KV 没有原子事务，这是已知限制。
- 单个坏节点可跳过而不终止整份订阅，因此同步需要通知或日志暴露部分失败。
- 非 YAML/nodelist 内容可以保留原始正文，但不一定更新 Node，这两类存储不能假设始终同步变化。
