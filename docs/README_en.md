<h1 align="center">
  <img src="../src-tauri/icons/icon.png" alt="Clash Verge AI" width="128" />
  <br>
  Clash Verge AI
  <br>
</h1>

<h3 align="center">
An enhanced proxy GUI based on <a href="https://github.com/clash-verge-rev/clash-verge-rev">Clash Verge Rev</a> tailored for modern AI environments and IP purity inspection.
</h3>

<p align="center">
  <a href="../LICENSE">
    <img src="https://img.shields.io/badge/license-GPL--3.0-blue.svg" alt="License: GPL-3.0" />
  </a>
  <a href="https://github.com/ericll2024/clash-verge-ai">
    <img src="https://img.shields.io/badge/repo-clash--verge--ai-orange.svg" alt="Repository" />
  </a>
</p>

<p align="center">
  Languages:
  <a href="../README.md">简体中文</a> ·
  <a href="./README_en.md">English</a>
</p>

---

## 📌 Open Source Notice & Compliance

This repository is an **unofficial secondary modification and enhancement fork** based on [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev) (originally descended from [zzzgydi/clash-verge](https://github.com/zzzgydi/clash-verge)), licensed under the **GNU General Public License v3.0 (GPL-3.0-only)**.

- **Motivation**: Tailored to address modern strict access constraints of AI platforms (ChatGPT, OpenAI, Google Gemini) and the demand for high-purity exit nodes.
- **GPLv3 Obligations**: All source code changes are freely accessible and open-source under GPLv3. Attribution and copyright notices from original authors are strictly preserved.
- **Disclaimer**: Maintained independently by `ericll2024`. Not an official release of the Clash Verge Rev organization. For details, see [NOTICE](../NOTICE).

---

## 🌟 Key Features of Clash Verge AI

Building upon the robust capabilities of Clash Verge Rev (Tauri 2, embedded Mihomo kernel, modern UI, profile scripts):

### 1. 🤖 Dedicated "AI Group" & Dynamic Route Injection
- Automatically registers an `AI分组` (AI Group) proxy selector in kernel runtime configs.
- Prepends OpenAI / ChatGPT / Google Gemini domain and geosite rules to the top of the routing chain.
- Seamless across remote profile subscription updates without requiring manual rule tuning.

### 2. ⚡ Concurrent ChatGPT & Gemini Unlock Verification
- One-click testing directly from the AI Group card.
- Concurrently validates whether candidate nodes satisfy ChatGPT Web and Google Gemini regional access checks.
- Automatically recruits double-qualified nodes into the AI group upon completion.

### 3. 🛡️ IPPure Exit IP Purity & Fraud Score Inspection
- Integrates with **[IPPure](https://ippure.com/)** and IP intelligence endpoints.
- Unveils real exit IP, ASN, ISP organization, and residential vs datacenter designation.
- Color-coded purity badge (0-15 Green = Excellent low risk, Blue = Good, Orange = Moderate, Red = High risk).

### 4. 🧩 Decoupled Architecture & Upstream Sync Safeguard
- Zero-conflict design: core feature implementation stays in isolated Rust and TypeScript files.
- Bundled with [`./scripts/update-upstream.sh`](../scripts/update-upstream.sh) for clean and fast upstream git rebases.

---

## 🛠️ Development & Build

Ensure Node.js, pnpm, and Rust (MSRV 1.95+) are installed:

```bash
# 1. Clone repository
git clone https://github.com/ericll2024/clash-verge-ai.git
cd clash-verge-ai

# 2. Install dependencies & prebuild
pnpm install
pnpm run prebuild

# 3. Launch development mode
pnpm dev
```

---

## 🔄 Sync with Upstream

Keep your changes on your personal `origin` remote and fetch official updates from `upstream`. Commit and push your feature branch before merging a release tag:

```bash
git fetch upstream --tags
git switch feat/ai-group
git merge v2.5.6
```

For later releases, substitute the corresponding tag. Resolve conflicts by keeping the AI-group implementation and applying upstream core and dependency changes.

---

## 💡 Acknowledgements

Clash Verge AI stands on the shoulders of giants:
- [clash-verge-rev/clash-verge-rev](https://github.com/clash-verge-rev/clash-verge-rev)
- [zzzgydi/clash-verge](https://github.com/zzzgydi/clash-verge)
- [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)
- [tauri-apps/tauri](https://github.com/tauri-apps/tauri)
- [IPPure](https://ippure.com/)

---

## Privacy

Clash Verge AI does not collect user data. Configuration and logs stay on your device. See the [Privacy Policy](../PRIVACY.md).

## 📄 License

Licensed under **GNU General Public License v3.0 (GPL-3.0-only)**.
See [LICENSE](../LICENSE) and [NOTICE](../NOTICE).
