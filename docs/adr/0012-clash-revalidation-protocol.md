---
status: accepted
---

# 公开 Clash 配置使用 ETag 与 HEAD/304 重验证协议

公开 Clash 配置对渲染正文计算 SHA-256 ETag，并同时支持 GET、HEAD 和 `If-None-Match`/304；响应还通过 `profile-update-interval` 提供轮询节奏。该协议让 Worker 与 mihomo 等客户端可以复用同一组验证器和响应头，在内容未变化时省去响应正文。

## Considered Options

- 缓存渲染后的 YAML 与 ETag，使 HEAD/304 不再执行规则生成。
- 不支持 HEAD，只在每次 GET 后比较正文哈希。
- 将配置发布为静态文件，再让客户端轮询文件哈希。

## Consequences

- 渲染后的 YAML 与正文 SHA-256 以完整依赖指纹为不可变 key 存入 R2，并以 Cache API 作为数据中心本地 L1；不在 isolate 中保留完成值。命中无需重新解析规则、展开 Route、序列化 YAML 或重算正文 SHA-256。
- 每次请求仍先验证 Subscription Token，再读取小量 D1 依赖、NodeSet 代次和 Parsed manifest 版本并计算依赖哈希。产物命中不读取或反序列化 Parsed 正文；HEAD/304 在 R2 元数据命中时不读取 YAML 正文，普通 GET 仍需读取正文。依赖或 Ruleset 不可用时不凭旧 ETag 返回 304。
- 编译器版本由构建期对实际发布源码和 lockfile 计算 SHA-256，不能依赖人工同步常量。每次成功写入新依赖 hash 后异步清理同一 AppConfig 超过一小时宽限期的旧 R2 产物；清理失败只影响存储用量，不影响新响应，并发读取 miss 会回到编译重试而不是直接失败。
- GET、HEAD 和 304 必须共享一致的验证器及响应头，公开路由需要显式注册 HEAD。新鲜编译与缓存命中通过同一响应构造函数生成外部表示，R2 自动 ETag 不替代正文 SHA-256。
- `profile-update-interval` 是 Worker 与客户端的跨组件契约，修改它会影响现有轮询行为。
- mihomo wrapper 对该协议的消费及无 ETag 时的正文 SHA-256 回退见 [ADR-0013](./0013-go-mihomo-wrapper.md)。
