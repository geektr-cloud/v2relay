---
status: accepted
---

# 订阅原始内容与物化 Node 分层存储

订阅同步同时维护两类事实：原始正文写入 R2，解析后的 Node 写入 D1，以支持独立筛选、定价、聚合和配置生成。Node 使用由 Subscription ID 与协议 URL 生成的确定性 UUIDv5，并在一次原子 D1 `db.batch` 中整体删除再分块插入该订阅的节点，随后才覆盖 R2 正文。

## Considered Options

- 每次生成配置时临时解析原始订阅，不维护 Node 表。
- 使用独立异步任务生成 Node。
- 按节点 diff/update，而非整体替换。
- 只在 R2 保存原始订阅，不建立关系数据。

## Consequences

- 确定性 ID 让重复同步产生稳定身份，但整体 delete/create 仍会重建记录并覆盖本地修改，不等于保留手工编辑的 upsert。物化 Node 始终具有非空 `subscriptionId` 且 `appConfigId = null`；只有不属于 Subscription 的自建 Node 可以保存仅用于管理展示的 AppConfig 关联。
- 历史 `Home` Subscription 只是无空订阅模型时期的容器。本次上线已在结构迁移后单独将其名下 3 个节点转换为自建 Node，并由既有触发器推进 NodeSet 代次；版本化迁移不包含这次数据转换，其他历史来源不变，Home 记录本身保留。
- D1 batch 失败会回滚整组删除和插入，并阻止 R2 覆盖，避免“旧 Node + 新正文”这一方向的半写状态。
- 每条 INSERT 分块后不得超过 D1 的 100 个绑定参数；空节点数组仍执行删除，但不构造空 INSERT。
- D1 成功而 R2 失败时仍可能出现“新 Node + 旧正文”；跨 D1/R2 没有原子事务，这是已知限制。
- 单个坏节点可跳过而不终止整份订阅，因此同步需要通知或日志暴露部分失败。
- 非 YAML/nodelist 内容可以保留原始正文，但不一定更新 Node，这两类存储不能假设始终同步变化。
- `NodeSetState` 是完整 Node 集的全局发布代次。`Node` 的 INSERT、UPDATE、DELETE 触发器在与业务写相同的 D1 单元中递增代次，覆盖手工 CRUD 和整体物化；AppConfig 命中因此不必读取全部 Node。稳定 UUID 不是内容版本，D1 成功而 R2 失败时已经推进的 NodeSet 代次仍会正确阻止旧发布产物命中。每次整体物化即使内容相同也会推进代次并造成粗粒度重编译，这是用少量假失效换取命中路径不读取/哈希全量 Node 的明确取舍。
