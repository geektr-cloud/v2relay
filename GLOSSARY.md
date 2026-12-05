# v2relay 领域术语

v2relay 将上游代理订阅整理为可筛选的节点，再把节点与规则编译为可分发的客户端配置。本术语表统一这些概念在产品、代码和文档中的含义。

## 订阅与节点

**Provider**:
一组 **Subscription** 的来源或运营方，同时承载该来源的同步行为。
_Avoid_: 订阅、节点提供商

**Subscription**:
属于一个 **Provider** 的可同步或手工维护的订阅来源，可物化为多个 **Node**。
_Avoid_: Provider、配置档案

**Node**:
一个可独立筛选和输出的代理端点。自建 Node 不属于 Subscription，可选择关联一个 **AppConfig** 用于管理展示；订阅来源 Node 由 **Subscription** 同步物化，不能保留该关联。
_Avoid_: 订阅、代理组

**NodeSet**:
发布时作为整体参与 **AppConfig** 依赖指纹的全部 **Node** 集合；其 D1 代次随任意 Node 写入原子推进，不等于单个 Node 的稳定 UUID。
_Avoid_: Node 版本、单个 Subscription

**Tag**:
通过名称和关键词匹配 **Node** 的用户定义标签。
_Avoid_: 分组、地区

**Region Tag**:
由内置地区数据匹配产生的地理 **Tag**，可以没有对应的用户定义标签记录。
_Avoid_: 地区分组、注册标签

## 规则与配置

**Ruleset**:
可复用的远程或内联规则集合，供 **Route** 引用。
_Avoid_: Route、规则提供器

**Route**:
**AppConfig** 中把节点筛选、**Ruleset** 和目标 **Policy** 组合起来的一条路由决策。
_Avoid_: 前端路由、路由表、规则集

**Policy**:
**Route** 和规则的出站目标，例如代理、直连或拒绝。
_Avoid_: 节点、代理组

**AppConfig**:
可发布的客户端配置档案，组合基础模板、**Route**、节点筛选和 **Subscription Token**。自建 Node 的关联只用于管理展示，不改变现有筛选与发布内容。
_Avoid_: 应用设置、Subscription

**Parsed Copy**:
**Ruleset** 经解析和归一化后形成的规则快照，供生成 **AppConfig** 时复用。
_Avoid_: 原始规则、最终配置

**Published Artifact**:
由 **AppConfig**、有序 **Route**、**NodeSet** 代次及实际 **Parsed Copy** 内容哈希共同寻址的不可变 Clash YAML 与正文 SHA-256；R2 保存权威副本，Cache API 只作本地加速。
_Avoid_: StaticFile、Subscription 原始快照

**Cache Manifest**:
外部资源在 R2 中的强一致当前指针，记录内容哈希、来源状态和绝对过期时间，并指向不可变正文对象；不是 Cache API 条目或 D1 业务行。
_Avoid_: 缓存键、Published Artifact

## 分发与运维

**StaticFile**:
通过公开文件端点分发的缓存文件，不是管理界面的前端静态资源。
_Avoid_: ASSETS、私密文件

**Client URL Test**:
根据访客请求的地理属性判定服务可用性和来源地域的客户端探测，与 Clash URL Test 代理组及 **Region Tag** 无关。
_Avoid_: Clash URL Test、Region Tag

**Subscription Token**:
属于 **AppConfig** 的可轮换公开访问凭据，与管理员凭据相互独立。
_Avoid_: API_TOKEN、管理员 Token

**Management API Token**:
后台唯一的可轮换、可启停自动化访问凭据，与管理浏览器会话和 **Subscription Token** 相互独立。
_Avoid_: API_TOKEN、登录密码、Subscription Token

**Passkey**:
经 `github:geektheripper` 所发布 OpenPGP 公钥的持有证明授权登记，用于后台管理登录的公钥凭据；不对应用户、账户或用户名。
_Avoid_: root、GitHub OAuth、管理密码、Subscription Token

**SystemNotice**:
系统为同步、解析或其他需要管理员关注的问题产生的记录。
_Avoid_: 用户通知、普通日志
