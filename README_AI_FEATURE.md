# Clash Verge Rev - AI 分组与 IPPure 纯净度检测功能指南

本功能为 Clash Verge Rev 提供了原生的 **AI 专属分组**、**ChatGPT & Gemini 智能解锁测试与自动加入**，以及针对 AI 分组下节点的 **IPPure（https://ippure.com/）IP 纯净度与欺诈风险评分** 检测。

---

## 🌟 核心功能一览

### 1. AI 专用分组与路由自动注入
- **自动创建分组**：在代理列表中自动生成名为 **【AI分组】** 的选择器分组。
- **精准规则前置**：在内核规则链顶层自动注入 ChatGPT、OpenAI、Google Gemini 等主流 AI 服务规则：
  - `DOMAIN-SUFFIX,openai.com,AI分组`
  - `DOMAIN-SUFFIX,chatgpt.com,AI分组`
  - `DOMAIN-SUFFIX,oaistatic.com,AI分组`
  - `DOMAIN-SUFFIX,oaiusercontent.com,AI分组`
  - `DOMAIN-KEYWORD,openai,AI分组`
  - `DOMAIN-KEYWORD,chatgpt,AI分组`
  - `DOMAIN-SUFFIX,gemini.google.com,AI分组`
  - `DOMAIN-SUFFIX,generativelanguage.googleapis.com,AI分组`
  - `DOMAIN-SUFFIX,bard.google.com,AI分组`
  - `DOMAIN-SUFFIX,makersuite.google.com,AI分组`
  - `DOMAIN,ai.google.dev,AI分组`
  - `DOMAIN-SUFFIX,ippure.com,AI分组`
  - `GEOSITE,openai,AI分组`
  - `GEOSITE,google-gemini,AI分组`
- **订阅更新自适应**：不论切换订阅或更新远程订阅配置，AI 分组与路由规则均由内核配置增强管线自动保障，无需手动配置规则。

### 2. 智能测试与合格节点自动加入
- 在【AI分组】卡片右上角点击 **【AI 节点测试】**。
- 自动遍历候选节点，实时测试：
  - **ChatGPT Web** 解锁状态（检查 Cloudflare trace 与 compliance 接口）。
  - **Google Gemini** 解锁状态（检查地域代码是否在封锁名单内）。
- 测试完成后，同时支持两款 AI 服务的节点将被标记为 **【合格】**，并**自动同步加入到【AI分组】** 中热重载生效。

### 3. IPPure 纯净度评分（仅针对 AI 分组）
- **按需测试**：点击【AI分组】右上角 **【测纯净度】** 或直接点击节点上的徽章，仅针对 AI 分组内的节点测试其出口 IP 在 **https://ippure.com/**（接口：`https://my.ippure.com/v1/info`）的质量。
- **直观展示**：
  - 节点卡片右侧直接展示纯净度徽章（例如：`纯净度 85` 或 `测纯净度`）。
  - 绿灯（0~15 极低风险）、蓝灯（16~40 低风险）、橙灯（41~70 中等风险）、红灯（>70 高风险）。
  - 鼠标悬浮徽章可查看浮层详情：**真实出口 IP**、**国家与城市**、**ISP 与 ASN 组织**、**是否为原生住宅 IP (Residential) 或机房 IP (Datacenter)**、**欺诈风险分 (fraudScore)** 与 **检测时间**。

---

## 🛡️ 代码架构与跨版本拉取保障（抗 Git Pull 冲突）

为了彻底实现 **“以后拉取代码后，我的功能还在”** 的目标，本项目采用了以下三层防御设计：

### 1. 业务逻辑 100% 独立成文件（零冲突区）
所有核心功能均存放在独立的自包含文件中，即使上游主线代码频繁重构，也不会与这些新文件产生合并冲突：
- 后端逻辑：`src-tauri/src/feat/ai_group.rs`、`src-tauri/src/cmd/ai_group.rs`
- 前端逻辑：`src/services/ai-group-service.ts`、`src/components/proxy/ai-group/*`

### 2. 核心文件极简侵入挂载（仅 1~3 行）
对上游已有文件的改动严格限制在几行独立的引用与挂载点：
- `src-tauri/src/enhance/mod.rs`：仅增加 1 行调用 `crate::feat::ai_group::enhance_ai_group(config).await;`
- `src-tauri/src/cmd/mod.rs` & `src-tauri/src/lib.rs`：仅注册命令模块
- `src/components/proxy/proxy-render.tsx`：仅在组名等于 `AI分组` 时挂载工具栏
- `src/components/proxy/proxy-item.tsx`：仅在组名等于 `AI分组` 时挂载纯净度徽章

### 3. 数据与配置物理分离
用户测试出的合格节点列表以及 IPPure 纯净度评分缓存统一持久化保存在用户配置目录：
- 路径：`~/.config/clash-verge/ai_group.json`（或 App Home 目录）与浏览器本地持久存储。
- 即使重新克隆代码或重置 Git 仓库，已测出的 AI 节点与评分数据均完好保留。

---

## 🚀 后续拉取上游最新代码的正确姿势

当你需要同步 upstream（官方仓库最新版本）代码时，有以下三种非常便捷安全的方式：

### 推荐方式一：使用一键安全更新脚本（最省心）
在项目根目录下直接执行：
```bash
./scripts/update-upstream.sh
```
该脚本会自动：
1. 暂存当前未提交的修改（`git stash`）。
2. 从官方拉取最新提交（`git fetch origin`）。
3. 执行安全变基（`git rebase origin/dev`）。
4. 恢复你的暂存修改，并自动更新离线补丁备份文件。

### 推荐方式二：标准 Git Rebase（开发者常用）
```bash
git fetch origin
git rebase origin/dev
```

### 备选方式三：使用离线补丁一键重新应用（兜底方案）
项目每次提交或更新都会在 `patches/ai-group-feature.patch` 生成一份完整的补丁文件。
如果你在未来拉取了上游全新分支、或者完全重置了代码：
```bash
git apply patches/ai-group-feature.patch
```
一秒即可将完整的 AI 分组与 IPPure 功能全部恢复。
