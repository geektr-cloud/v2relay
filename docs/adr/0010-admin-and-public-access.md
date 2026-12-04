---
status: accepted
---

# 管理认证与公开 Capability URL 分离

后台管理登录使用 Passkey，不引入用户、账户、用户名或共享登录密码。`INITIAL_PUBLIC_KEY=github:geektheripper` 只提供 OpenPGP 公钥来源；credential-only PGP proof 将一次性 UUIDv7、Passkey credential ID 与 COSE 公钥绑定，验证通过后才能持久化新凭据。WebAuthn 的协议展示字段不映射领域用户。

登录成功后，独立保存在内部 Setting 中的随机 secret 签发包含签发和到期时间的 7 天管理能力 Session；服务端同时验证签名与到期时间，不接受只有 Cookie `Max-Age` 的旧格式。自动化调用改用单个 Management API Token；它只保存 SHA-256 哈希，可轮换和启停，完整明文仅在生成或轮换时返回一次。Token 可以调用业务管理 API，但不能修改自身、Passkey 或安全 Setting。Bearer 与 Session 不互相降级，Session 写请求要求显式同源 Origin。

公开订阅不使用管理凭据或 AppConfig ID，而使用每个 AppConfig 独立、可轮换的 Subscription Token，使订阅 URL 可以分发并在泄露后单独失效。StaticFile 也属于公开分发面，但其 URL 只使用文件 ID 或名称，不具备 Subscription Token 的 capability 语义。StaticFile 正文始终作为附件并提供限制性 CSP，避免公开上游主动内容在同源管理后台获得脚本能力。

## Considered Options

- 固定 `root` 与 `API_TOKEN`，同时充当登录密码和 Cookie HMAC 密钥。
- 多用户账户、RBAC 和独立 Session 存储。
- GitHub OAuth、Cloudflare Access、OIDC 或其他外部身份提供方。
- 明文、多份或带权限 scope 的自动化 Token。
- 所有公开内容都要求后台认证。
- 使用带过期时间和签名的订阅 URL，或独立只读 Subscription Token。

## Consequences

- 不需要用户表、Session 表或 GitHub OAuth client secret；删除 Passkey 不追溯撤销已签发 Session，登出只清理当前浏览器。
- 零凭据时才能匿名执行登记 attestation，且始终需要有效 PGP proof；已登录添加 Passkey 也不能省略该证明。
- Management API Token 轮换立即作废旧凭据且没有宽限期，启停不影响管理 Session；每次 Bearer 认证读取 D1，不依赖 isolate 缓存。
- Session 写请求的同源校验与 Bearer/Session 分离避免浏览器凭据被误用作自动化失败后的 fallback。
- Subscription Token 会出现在 URL、二维码和客户端配置中；轮换是撤销旧 URL 的主要手段。平台 invocation logs 与自动 Traces 会记录完整 URL，因此当前关闭 invocation logs 且不启用自动 Traces，应用日志和 SystemNotice 只保留脱敏诊断。
- StaticFile 应按公开内容处理，不能用于私密文件；强制下载只隔离浏览器主动内容，不改变其公开性。
- `AppConfig.apiToken` 当前没有数据库唯一约束，公开查询取单个匹配行；这是已知限制，不是有意接受的碰撞语义。
