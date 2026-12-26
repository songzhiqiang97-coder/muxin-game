# 技术架构与开发路线图

## 1. 技术选型（Web 先行 → 后期打包 `.exe`）

| 阶段 | 选型建议 | 理由 |
| :--- | :--- | :--- |
| **前端与游戏引擎** | TypeScript + Vite + HTML5 Canvas（按需引入 PixiJS / Phaser） | 轻量、无重型引擎门槛、非常适合与 AI 协作快速迭代 |
| **在线试玩托管** | GitHub Pages / Vercel / Cloudflare Pages | 推送代码自动免费上线，发链接给朋友点开就能测 |
| **三人联机方案** | 轻量 WebSocket 房间服务（PartyKit / Cloudflare Durable Objects）或 WebRTC | 3 人小房间状态同步足够轻量，输入 4 位房间号即可进房 |
| **后期打包 `.exe`** | Tauri（首选）或 Electron | 直接复用全部 Web 代码，包体小（Tauri 约 10MB 以内），支持本地文件存档 |

---

## 2. 模块划分原则

- `src/core/`：纯逻辑层（与浏览器 DOM 和渲染解耦），负责地图网格、实体状态、机关触发规则、通关判定。
- `src/generator/`：确定性伪随机数（Seeded PRNG）+ 职业机关约束生成器，输入 `(mode, roles, level, seed)` 输出保证可解的关卡数据。
- `src/roles/`：战士、猎人、牧师三职业的动作与技能实现，统一通过能力标签（如 `canPushHeavy`、`canLeapGap`、`canPurifyCurse`）与机关交互。
- `src/save/`：统一存档接口 `SaveStore`。
  - 网页版实现：`LocalStorageSaveStore`
  - `.exe` 桌面版实现：`FileSystemSaveStore`（后期无缝切换）
- `src/render/`：古代遗迹视觉表现层（石砖纹理、符文发光、战争迷雾与圣光遮罩、16:9 屏幕自适应）。
- `src/net/`：联机房间管理、房主权威状态同步、断线重连。

---

## 3. 里程碑规划

- **M0（当前）**：确定核心玩法方向、建立策划文档与仓库骨架、打通 GitHub 协作流程。
- **M1（单机核心验证）**：做出网页版原型，跑通随机生成引擎 + 战士/猎人/牧师基础机制 + 单人 1~100 关难度曲线与独立存档。
- **M2（在线试玩）**：免费部署网页版，发链接给朋友测试单人手感并收集反馈。
- **M3（三人联机）**：加入 4 位房间号联机大厅、三职业联机 1~100 关联动生成器、独立联机存档槽。
- **M4（美术打磨与打包 `.exe`）**：替换精致遗迹像素/手绘素材、加入音效与 BGM、通过 Tauri 打包为 Windows `.exe`。
