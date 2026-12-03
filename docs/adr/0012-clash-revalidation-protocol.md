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

- 每次请求仍先完整生成配置再计算 ETag，因此 HEAD/304 节省带宽，不节省数据库访问和生成计算。
- GET、HEAD 和 304 必须共享一致的验证器及响应头，公开路由需要显式注册 HEAD。
- `profile-update-interval` 是 Worker 与客户端的跨组件契约，修改它会影响现有轮询行为。
- mihomo wrapper 对该协议的消费及无 ETag 时的正文 SHA-256 回退见 [ADR-0013](./0013-go-mihomo-wrapper.md)。
