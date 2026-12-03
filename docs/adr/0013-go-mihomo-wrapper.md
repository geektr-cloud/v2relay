---
status: accepted
---

# 使用独立 Go Mihomo Wrapper 进行进程内热加载

Companion 采用独立 Go module，将 mihomo 主程序集成进薄 wrapper，通过配置 URL watcher 和 `hub.Parse` 在进程内加载变化，取代旧 Alpine 容器中的 shell keeper、替换配置文件和 SIGHUP 子进程方案。这样可以把变更检测、磁盘缓存和失败退避集中在同一程序内。

## Considered Options

- 保留旧 Docker shell keeper 和 SIGHUP。
- 使用原生 mihomo 配置文件，由 systemd 重启或重新加载。
- 使用独立配置分发 sidecar，不把 mihomo 链入同一二进制。

## Consequences

- 工具直接依赖 mihomo 内部 Go API，升级约束和构建链独立于 Worker，并提供单二进制及容器两种分发。
- 配置变化优先使用 ETag/HEAD，缺少 ETag 时比较正文 SHA-256。首次成功前失败时读取一次磁盘缓存；首次成功后失败则指数退避重试，并保留当前运行配置。
- HTTP 客户端使用独立 `net.Resolver`，避免触碰 mihomo 主程序安装过 panic 哨兵的默认 Resolver。
- 正常 watch 路径不再复刻旧 keeper 在替换配置前执行独立 `mihomo -t` 校验的流程；手工 `-t` 与热加载是不同路径。
- Wrapper 依赖公开配置的 ETag 和更新间隔语义，相关契约见 [ADR-0012](./0012-clash-revalidation-protocol.md)。
