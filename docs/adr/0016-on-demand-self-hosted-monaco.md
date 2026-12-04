---
status: accepted
---

# 管理后台按需自托管 YAML-only Monaco

AppConfig 模板编辑器使用项目内自托管的 Monaco，不再于已认证管理后台中从第三方 CDN 加载编辑器脚本、样式、字体和 Worker。Monaco 及其通用 editor Worker 只进入 AppConfig 编辑器的动态依赖图；当前只保留 YAML Monarch 支持和通用编辑能力，不引入 JSON、CSS、HTML 或 TypeScript language workers。

## Considered Options

- 继续从固定版本的 jsDelivr URL 加载完整 Monaco。
- 自托管 Monaco 根入口及全部语言服务。
- 将旧 AMD `min/vs` 目录复制到公开静态资源。
- 用普通 textarea 替换 Monaco。

## Consequences

- 自托管的主要收益是供应链隔离、可用性和同源 CSP 边界，不是首屏包体优化。编辑器首次打开仍需下载约 3.6 MB 的异步 JavaScript chunk，不能通过提高 chunk 警告阈值隐藏该成本。
- YAML-only 入口依赖 Monaco 内部模块布局，因此直接依赖必须锁定版本；升级时核对 standalone contributions、YAML contribution、样式、字体和 editor Worker，并运行真实浏览器验证。
- Monaco 核心只提供 YAML 高亮与编辑，不提供 YAML Schema diagnostics；需要该能力时另行评估。
- 路由和编辑器保持按需加载，不在 HTML 中预加载 Monaco。完整 script CSP 与 Trusted Types 仍需独立验证内联样式及其余 UI 依赖，本决策不宣称已完成这些策略。
