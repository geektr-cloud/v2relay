---
status: accepted
---

# 外部资源缓存按资源采用不同存储与新鲜度模型

Subscription 和 Ruleset 使用 R2 作为权威存储，Cache API 作为数据中心本地的易失 L1；StaticFile 只使用 Cache API。不同资源不强行采用统一 TTL。旧 KV binding 仅为手工迁移保留，运行时代码不再读取或写入 KV。

## Considered Options

- 继续以 KV 保存所有正文及元数据。
- 每次访问都请求上游，不持久缓存。
- 以 Cache API 作为所有资源的唯一权威存储。
- 在 Worker 模块内增加完成值 L0/LRU。
- Subscription、Ruleset 和 StaticFile 采用同一 TTL 和强制刷新接口。

## Decision

- 每份 Subscription、Ruleset raw 和 Ruleset parsed 内容都是按 SHA-256 定位的不可变 R2 blob；blob 入库前使用 gzip 并以 `.gz` 后缀与旧 identity 对象隔离，`contentHash` 始终对应解压后的原始正文，manifest 记录 `blobEncoding: "gzip"`；不设置会触发透明解压的 HTTP `Content-Encoding`，读取按 manifest 手动解压。每资源的强一致 `current.json` manifest 选择当前 hash，并保存正文同代的状态与绝对过期时间。写入必须先 await blob，再 await manifest，R2 权威写不能退化成后台任务。
- Cache API 只加速已选定的 R2 generation，并保存解压后的正文以避免 L1 命中重复解压。内部 GET key 基于 `PUBLIC_ORIGIN`，path 同时包含 namespace 和确定性 hash，不复制调用者的 Authorization 或 Cookie。读取先确认 manifest，再查 L1；miss 时读取并解压 manifest 指向的 R2 blob，并可用 `waitUntil` 回填。L1 读写失败只影响性能，管理响应不暴露 R2 ETag。
- Subscription 是没有 TTL 的稳定快照。显式刷新或手工上传才替换 current manifest；没有 URL 时仍可读取已有手工快照。D1 Node batch 成功之后才允许写 R2，D1 成功而 R2 失败仍是需要恢复的部分状态。
- Ruleset raw 和 parsed 各有独立 24 小时 `expiresAt`。`maxAge` 只是 raw 回源年龄门槛，不能延长绝对过期；L1 回填只使用剩余 TTL，命中不续期。raw 身份包含 `sourceFingerprint` 和内容 hash；parsed 还绑定 `rawHash`、`parsedContentHash` 与 `parserVersion`，从而拒绝新 raw 与旧 parsed 的跨代组合。
- StaticFile 不进入 R2，也不读取 KV。它按 ID 使用版本不敏感的内部 Cache key，force 绕过读缓存并回源后原地覆盖。Cache miss、淘汰或绝对过期都会回源；正文 SHA-256 仍作为应用 ETag，Cache put 失败不能吞掉新正文响应。
- 不保存完成值内存缓存，也不设置 L0/LRU。`cacher` 仅对同确定性 key 的 in-flight 工作做 singleflight，完成后不保留结果，rejected 立即逐出。Response 与 R2 body stream 不跨请求复用。

## Consequences

- R2 提供跨数据中心权威快照，Cache API 仍可能随时淘汰；因此 L1 miss 是正常路径，不代表资源不存在。
- Ruleset 原始缓存与 Parsed Copy 携带来源和 generation 身份，本地来源变化会使副本失效。强制 raw 刷新会删除旧 parsed manifest；即使删除失败，`rawHash` 核对也不会误用旧副本。损坏但仍属于当前 generation 的 parsed 正文继续返回 `corrupt-parsed-copy`，不静默重建；普通 miss 则可从可用 raw 重建。
- 上游读取分别设置字节上限并统一使用 30 秒超时：StaticFile 32 MiB、Subscription 16 MiB、Ruleset 8 MiB。超限、超时和读取失败不得覆盖已有 D1/R2 数据。
- `scripts/migrate-cache-storage.mjs` 是唯一旧 KV 迁移路径，默认 `--local` dry-run，实际执行需 `--apply`，远程还必须显式 `--remote`。脚本只处理 allowlist 前缀：复制 Subscription/Ruleset raw/parsed 并保留 `cachedAt` 与绝对过期，StaticFile 旧键仅逐个删除；不会双读、清空 namespace 或自动操作生产。复制类旧 KV 保留以便审计；重跑时已有 R2 manifest 必须跳过，不能用旧 KV 回退较新的线上代次，StaticFile 删除前应先确认新代码已不依赖 KV。
- 修改 manifest、blob key 或 parser 身份格式时，必须同步运行时、迁移脚本和公开读取端点；无需 D1 schema 迁移。
