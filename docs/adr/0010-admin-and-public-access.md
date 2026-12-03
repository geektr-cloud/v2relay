---
status: accepted
---

# 单管理员认证与公开 Capability URL 分离

后台采用单管理员模型：固定 `root` 用户和 `API_TOKEN` 共享密钥建立 HMAC 签名 Cookie 会话。公开订阅不使用该管理员凭据或 AppConfig ID，而使用每个 AppConfig 独立、可轮换的 Subscription Token，使订阅 URL 可以分发并在泄露后单独失效。

StaticFile 也属于公开分发面，但其 URL 只使用文件 ID 或名称，不具备 Subscription Token 的 capability 语义。

## Considered Options

- 多用户账户、RBAC 和独立 Session 存储。
- 接入 Cloudflare Access、OIDC 或其他外部身份提供方。
- 所有公开内容都要求后台认证。
- 使用带过期时间和签名的订阅 URL，或独立只读 API Token。

## Consequences

- 不需要用户表、Session 表或外部身份服务，但没有角色体系和独立 Session 撤销。
- 修改 `API_TOKEN` 会同时改变登录密码和 Cookie HMAC 密钥，从而使既有签名会话失效。
- Subscription Token 会出现在 URL、二维码和客户端配置中；轮换是撤销旧 URL 的主要手段。
- StaticFile 应按公开内容处理，不能用于私密文件。
- `AppConfig.apiToken` 当前没有数据库唯一约束，公开查询使用 `findFirst`；这是已知限制，不是有意接受的碰撞语义。
