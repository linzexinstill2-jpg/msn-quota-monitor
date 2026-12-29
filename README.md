# MSN Quota Monitor｜AI 额度监控与安全切号悬浮窗

一个轻量、可置顶、低边框玻璃质感的 Electron 桌面额度监控工具。既可同时展示 **Codex + Gemini / Antigravity** 双平台额度，也支持一键切换为 **单 Codex 紧凑模式**——选择单 Codex 后会彻底移除 Gemini 行并自动收紧悬浮窗高度，不占多余屏幕空间。

> **隐私声明**：本仓库不包含任何真实账号、Cookie、Token、本地路径或运行数据库；所有凭据仅在用户本机通过 Electron `safeStorage` 加密保存。以下截图均来自纯虚构 `--smoke` 测试数据。

## 效果预览（虚构演示数据）

| 双平台迷你胶囊（Codex + Gemini） | 单 Codex 紧凑胶囊（隐藏 Gemini 行） |
| :---: | :---: |
| ![Dual Mini](docs/mini-dual.png) | ![Codex Only Mini](docs/mini-codex-only.png) |

![Codex Only Manager](docs/manager-codex-only.png)

## 核心亮点

1. **单 Codex / 双平台视图自由切换**
   - 在面板「设置」抽屉或系统托盘菜单勾选「仅显示 Codex（隐藏 Gemini）」。
   - 开启 **单 Codex 模式** 后：
     - 置顶迷你胶囊直接不渲染 Gemini 行（DOM 完全移除），窗口高度自动从 `72px` 收紧为 `48px`；
     - 悬浮卡片自动收窄为单列宽度（`390px`）；
     - 管理面板隐藏 Gemini 卡片与管理区，且不再弹出 Gemini 读取提示。
2. **安全多账号切号与自动预热**
   - 凭据使用系统 `safeStorage` 本地加密归档，受保护的当前使用中账号不可误删。
   - 切号前先核对目标账号身份，再安全关闭客户端、替换登录凭据并重启核验；也可为备用账号设置每天定时或 5 小时重置后的自动预热。
3. **重置提醒**
   - 自动追踪 **5 小时额度**与**每周额度**重置时间节点，支持到达重置时间后记录刷新状态。
   - 可通过环境变量 `QUOTA_REMINDER_HOOK`（及可选 `QUOTA_REMINDER_PYTHON`）挂载自定义通知脚本（飞书/Webhook/本地队列等），未配置时仅在本地运行，不发出任何第三方请求。
4. **重置卡查看**
   - 卡片与管理面板内置可展开的「重置卡」明细面板，直观显示可用重置卡数量、每张卡的到期时间以及当前套餐是否适用。
5. **重置时间与订阅到期时间查看**
   - 实时显示 5 小时与每周额度的剩余百分比、官方重置时间与倒计时（官方未返回数据时严格显示 `—`，绝不伪造 `0%`）。
   - 支持手动记录或读取登录信息中的**订阅到期时间**，并在到期前 **3 天**、**1 天** 和 **到期时** 弹出桌面提醒（可一键测试提醒与开关）。

## 视图形态

- **迷你胶囊（Mini）**：置顶不抢焦点、可自由拖动、单击展开悬浮卡片；单 Codex 模式高度 `48px`，双平台模式高度 `72px`。
- **悬浮卡片（Card）**：无边框透明圆角，集中展示额度、重置时间、订阅到期与重置卡展开明细。
- **管理面板（Manager）**：完整的多账号列表、一键切号、自动预热计划、订阅到期编辑、主题切换（深色/浅色玻璃）与开机自启开关。

## 快速开始（Windows）

```bash
npm install
npm start
```

### 可选环境变量

| 变量名 | 说明 | 默认值 |
| --- | --- | --- |
| `QUOTA_MONITOR_DATA_DIR` | 本地加密数据与配置目录 | `%APPDATA%\msn-quota-monitor` |
| `QUOTA_MONITOR_BASE_DIR` | Antigravity 隔离配置根目录 | `~/.msn-quota-monitor/profiles` |
| `CODEX_HOME` | 官方 Codex 配置目录 | `~/.codex` |
| `QUOTA_REMINDER_HOOK` | 可选 Python 通知脚本路径（通过 stdin 接收 JSON 事件） | 未启用（纯本地） |
| `QUOTA_REMINDER_PYTHON` | 运行通知脚本的 Python 可执行文件 | `python` |

## 校验与测试

```bash
# 仅做全源码语法检查（无需启动 Electron）
npm run check

# 使用纯虚构账号数据启动 Electron 端到端冒烟测试
npm run smoke
```

冒烟测试（`--smoke`）在临时目录运行，使用完全虚构的 `synthetic-one` / `synthetic-two` 数据，不会读取或改动本机真实凭据。覆盖范围包含：
- 双平台与单 Codex 切换（确认 `#geminiMini` 完全移除且窗口高度收紧至 `≤ 50px`）；
- 重置卡明细展开、订阅到期保存与校验、到期提醒开关、自动预热计划；
- 深浅主题共享、窗口拖拽与置顶保护、渲染进程崩溃自恢复。

## 许可证

MIT © MSN
