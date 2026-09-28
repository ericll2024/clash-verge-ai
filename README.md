<h1 align="center">
  <img src="./src-tauri/icons/icon.png" alt="Clash Verge AI" width="128" />
  <br>
  Clash Verge AI
  <br>
</h1>

<h3 align="center">
基于 <a href="https://github.com/clash-verge-rev/clash-verge-rev">Clash Verge Rev</a> 二次开发，面向现代 AI 环境与 IP 纯净度检测的代理客户端
</h3>

<p align="center">
  <a href="https://github.com/ericll2024/clash-verge-ai/blob/feat/ai-group/LICENSE">
    <img src="https://img.shields.io/badge/license-GPL--3.0-blue.svg" alt="License: GPL-3.0" />
  </a>
  <a href="https://github.com/ericll2024/clash-verge-ai">
    <img src="https://img.shields.io/badge/repo-clash--verge--ai-orange.svg" alt="Repository" />
  </a>
</p>

<p align="center">
  Languages:
  <a href="./README.md">简体中文</a> ·
  <a href="./docs/README_en.md">English</a>
</p>

---

## 📌 开源与二次修改声明 (Notice & Compliance)

本项目为基于 [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev)（继承自 [zzzgydi/clash-verge](https://github.com/zzzgydi/clash-verge)）的**非官方二次修改与增强版本**，严格遵循 **GNU General Public License v3.0 (GPL-3.0-only)** 开源协议。

- **修改目的**：针对当前日益严苛的 AI 访问环境（ChatGPT、Google Gemini 等封锁及风控）以及对代理节点出口质量的诉求，增加原生专属 AI 路由、可用性并发解锁检测与 IP 纯净度评分能力。
- **开源协议保持**：遵循 GPLv3 许可证要求，本项目的修改代码全部公开开源，保留原作者团队版权与贡献记录。
- **免责声明**：本项目由社区开发者 `ericll2024` 个人维护，非 Clash Verge Rev 官方团队发布。所有测速、解锁及 IP 纯净度评估仅供网络连通性调试与研究参考。详细声明请阅读 [NOTICE](./NOTICE)。

---

## 🌟 Clash Verge AI 核心特性

在继承 Clash Verge Rev 全部优异功能（跨平台 Tauri 2、内嵌 Mihomo/Clash.Meta、现代 UI、订阅增强、脚本合并等）的基础上，新增以下专属能力：

### 1. 🤖 原生【AI分组】与自动规则链前置
- 内核配置管线自动注入名为 **【AI分组】** 的代理选择器。
- 自动将 ChatGPT (OpenAI)、Google Gemini 等相关域名和 GEOSITE 规则前置到规则链顶层：
  - `DOMAIN-SUFFIX,openai.com` / `chatgpt.com` / `oaistatic.com` / `oaiusercontent.com`
  - `DOMAIN-SUFFIX,gemini.google.com` / `generativelanguage.googleapis.com` / `bard.google.com` / `ai.google.dev`
  - `DOMAIN-SUFFIX,ippure.com`
  - `GEOSITE,openai` / `GEOSITE,google-gemini`
- 无论切换订阅或远程配置更新，AI 分组与路由规则始终自动生效，告别手动写配置。

### 2. ⚡ ChatGPT & Gemini 双解锁并发检测与自动收纳
- 在【AI分组】卡片右上角支持一键发起 **【AI 节点测试】**。
- 高性能并发测试当前节点对 **ChatGPT Web**（Cloudflare 阻断与合规性接口）与 **Google Gemini**（区域封锁状态）的解锁可用性。
- 双解锁同时通过的节点标记为 **【合格】**，并可一键**自动加入到【AI分组】** 热重载生效。

### 3. 🛡️ IPPure 出口 IP 纯净度与欺诈风险打分
- 深度集成 **[IPPure](https://ippure.com/)** 数据接口。
- 一键测试 AI 节点出口 IP 真实信息：**真实出口 IP**、**国家与城市**、**ISP/ASN 归属**、**原生住宅 IP (Residential) vs 机房 IP (Datacenter)**。
- 直观纯净度评分（100 - 欺诈分）：
  - 🟢 **极佳 (0~15 极低风险)**
  - 🔵 **良好 (16~40 中低风险)**
  - 🟠 **一般 (41~70 中等风险)**
  - 🔴 **高风险 (>70 风险)**
- 鼠标悬浮徽章即可查看详细审计弹窗，节点质量一目了然。

### 4. 🧩 高内聚架构与防上游合并冲突设计
- 所有核心业务逻辑独立为独立 Rust / TypeScript 模块，不破坏上游核心流转。
- 自带 [`./scripts/update-upstream.sh`](./scripts/update-upstream.sh) 维护脚本，未来随时平滑同步 upstream 最新代码而无需担心改动被冲掉。

---

## 🖥 界面预览 (Preview)

| Dark Mode (暗色) | Light Mode (亮色) |
| :---: | :---: |
| ![预览](./docs/preview_dark.png) | ![预览](./docs/preview_light.png) |

---

## 🛠️ 本地运行与开发 (Development)

在安装好 Node.js、pnpm 及 Rust 环境后：

```bash
# 1. 克隆本仓库
git clone https://github.com/ericll2024/clash-verge-ai.git
cd clash-verge-ai

# 2. 安装依赖并准备依赖
pnpm install
pnpm run prebuild

# 3. 启动开发模式
pnpm dev
```

如需以系统服务模式或 Sidecar 模式启动：
```bash
pnpm dev:service  # 开发独立服务
pnpm dev:sidecar  # 强制无特权 Sidecar 模式
```

---

## 🔄 同步上游官方最新代码

本项目保存在个人仓库 `origin`，官方仓库配置为 `upstream`。先提交并推送自己的功能分支，再获取官方更新；同步某个发布版本时，可在功能分支执行：

```bash
git fetch upstream --tags
git switch feat/ai-group
git merge v2.5.6
```

后续版本将标签替换为对应版本。合并时检查冲突，保留 AI 分组实现，并采用官方的核心与依赖更新。

---

## 💡 致谢与开源生态 (Acknowledgement)

Clash Verge AI 构建在众多优秀开源项目之上，衷心感谢以下先驱与项目：

- [clash-verge-rev/clash-verge-rev](https://github.com/clash-verge-rev/clash-verge-rev)：优秀强大的跨平台 Clash 内核 GUI。
- [zzzgydi/clash-verge](https://github.com/zzzgydi/clash-verge)：原版 Clash Verge 创作者。
- [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)：功能强大、维护积极的 Go 语言核心。
- [tauri-apps/tauri](https://github.com/tauri-apps/tauri)：轻量、安全、高效的现代化桌面应用框架。
- [IPPure](https://ippure.com/)：提供专业的出口 IP 质量与欺诈度检测数据。

---

## Privacy

Clash Verge AI does not collect user data. Configuration and logs stay on your device. See [PRIVACY.md](./PRIVACY.md).

## 📄 许可证与合规 (License)

本项目采用 **GNU General Public License v3.0 (GPL-3.0)** 许可证。
详细授权条款请参阅 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)。
