---
status: accepted
---

# 单 Cloudflare Worker 承载 SPA、API 与公开端点

项目需要在同一域名下提供管理界面、管理 API 和客户端分发端点。决定用一个 Cloudflare Worker 同时交付 Vue SPA、Hono API 及公开订阅和文件服务，以获得单部署单元、同源请求和端到端 Hono 类型共享。

## Considered Options

- 使用 Cloudflare Pages 托管 SPA，独立 Worker 提供 API。
- 分离前端与 Node/Hono 后端部署。
- 只提供 API，不内置管理 SPA。

## Consequences

- Vite 开发环境必须运行 Workers runtime，不能假设存在独立 Node API。
- 公开路由必须在 SPA fallback 前注册，这一顺序是服务契约。
- Hono `AppType` 可直接为 SPA 提供 RPC 类型，但共享模块必须遵守客户端导入边界。
- Cloudflare runtime、ASSETS、D1 和 KV 深入代码，迁移到其他平台不是单纯修改部署配置。
