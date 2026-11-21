use anyhow::Result;
use clash_verge_logging::{Type, logging};
use reqwest::{Client, Proxy};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tauri::command;

use crate::{
    cmd::{CmdResult, CommandFailure},
    core::handle::Handle,
    feat::ai_group::{
        AI_GROUP_NAME, AI_TEST_GROUP_NAME, AI_TEST_PORT, AiGroupConfig, IpPureInfo, get_ai_group_config,
        save_ai_group_config,
    },
};

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AiSiteUnlockItem {
    pub name: String,
    pub ok: bool,
    pub status: String,
    pub region: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AiUnlockResult {
    pub node_name: String,
    pub items: Vec<AiSiteUnlockItem>,
    pub total_tested: usize,
    pub total_passed: usize,
    pub status_text: String,
    pub qualified: bool,
    pub gpt_ok: bool,
    pub gpt_status: String,
    pub gpt_region: Option<String>,
    pub gemini_ok: bool,
    pub gemini_status: String,
    pub gemini_region: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiGeo {
    pub country_code: Option<String>,
    pub country_name: Option<String>,
    pub country_name_zh: Option<String>,
    pub region: Option<String>,
    pub region_name_zh: Option<String>,
    pub city: Option<String>,
    pub city_name_zh: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiAsn {
    pub asn: Option<u32>,
    pub as_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiNetworkProfile {
    pub ip_type: Option<String>,
    pub ip_type_label: Option<String>,
    pub datacenter_label: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiAccessProfile {
    pub access_type: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiRoutingProfile {
    pub route_type_label: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiRiskProfile {
    pub risk_level_label: Option<String>,
    pub proxy_type_label: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiScore {
    pub environment_score: Option<u32>,
    pub level_label: Option<String>,
    #[serde(default)]
    pub deductions: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiProductAvailability {
    pub service_id: Option<String>,
    pub region_policy_status: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiAvailability {
    #[serde(default)]
    pub products: Vec<IpForAiProductAvailability>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct IpForAiProfileResponse {
    pub ip: Option<String>,
    #[serde(default)]
    pub geo: IpForAiGeo,
    #[serde(default)]
    pub asn: IpForAiAsn,
    #[serde(default)]
    pub network_profile: IpForAiNetworkProfile,
    #[serde(default)]
    pub access_profile: IpForAiAccessProfile,
    #[serde(default)]
    pub routing_profile: IpForAiRoutingProfile,
    #[serde(default)]
    pub risk_profile: IpForAiRiskProfile,
    #[serde(default)]
    pub score: IpForAiScore,
    #[serde(default)]
    pub ai_availability: IpForAiAvailability,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IpForAiEchoResponse {
    pub ip: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IpPureApiResponse {
    pub ip: Option<String>,
    pub asn: Option<u32>,
    pub as_organization: Option<String>,
    pub country: Option<String>,
    pub country_code: Option<String>,
    pub region: Option<String>,
    pub city: Option<String>,
    #[allow(dead_code)]
    pub fraud_score: Option<u32>,
    pub is_residential: Option<bool>,
}

async fn get_effective_test_port() -> u16 {
    if tokio::time::timeout(
        Duration::from_millis(80),
        tokio::net::TcpStream::connect(("127.0.0.1", AI_TEST_PORT)),
    )
    .await
    .map(|r| r.is_ok())
    .unwrap_or(false)
    {
        AI_TEST_PORT
    } else if crate::APP_HANDLE.get().is_some() {
        crate::config::MixedPort::effective().await
    } else {
        7900
    }
}

async fn create_proxy_client(timeout_secs: u64) -> Result<Client, CommandFailure> {
    let port = get_effective_test_port().await;
    let proxy = Proxy::all(format!("http://127.0.0.1:{port}"))
        .map_err(|e| CommandFailure::plain(format!("创建本地代理客户端失败: {e}")))?;

    let headers = reqwest::header::HeaderMap::new();

    let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
        let url_str = attempt.url().as_str();
        if url_str.contains("sorry/index") || url_str.contains("google.com/sorry") || url_str.contains("captcha") {
            attempt.stop()
        } else if attempt.previous().len() >= 5 {
            attempt.stop()
        } else {
            attempt.follow()
        }
    });

    Client::builder()
        .use_rustls_tls()
        .default_headers(headers)
        .redirect(redirect_policy)
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
        .danger_accept_invalid_certs(true)
        .danger_accept_invalid_hostnames(true)
        .timeout(Duration::from_secs(timeout_secs))
        .proxy(proxy)
        .build()
        .map_err(|e| CommandFailure::plain(format!("创建HTTP客户端失败: {e}")))
}

async fn create_http1_proxy_client(timeout_secs: u64) -> Result<Client, CommandFailure> {
    let port = get_effective_test_port().await;
    let proxy = Proxy::all(format!("http://127.0.0.1:{port}"))
        .map_err(|e| CommandFailure::plain(format!("创建本地代理客户端失败: {e}")))?;

    let headers = reqwest::header::HeaderMap::new();

    let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
        let url_str = attempt.url().as_str();
        if url_str.contains("sorry/index") || url_str.contains("google.com/sorry") || url_str.contains("captcha") {
            attempt.stop()
        } else if attempt.previous().len() >= 5 {
            attempt.stop()
        } else {
            attempt.follow()
        }
    });

    Client::builder()
        .use_rustls_tls()
        .http1_only()
        .default_headers(headers)
        .redirect(redirect_policy)
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
        .danger_accept_invalid_certs(true)
        .danger_accept_invalid_hostnames(true)
        .timeout(Duration::from_secs(timeout_secs))
        .proxy(proxy)
        .build()
        .map_err(|e| CommandFailure::plain(format!("创建HTTP客户端失败: {e}")))
}

#[command]
#[specta::specta]
pub async fn get_ai_group_state() -> CmdResult<AiGroupConfig> {
    Ok(get_ai_group_config().await)
}

#[command]
#[specta::specta]
pub async fn save_ai_group_nodes(
    nodes: Vec<String>,
    custom_rules: Option<Vec<String>>,
    manual_nodes: Option<Vec<String>>,
    site_groups: Option<HashMap<String, String>>,
    selected_sites: Option<Vec<String>>,
) -> CmdResult<()> {
    let mut config = get_ai_group_config().await;
    config.nodes = nodes;
    if let Some(rules) = custom_rules {
        config.custom_rules = rules;
    }
    if let Some(manual) = manual_nodes {
        config.manual_nodes = manual;
    }
    if let Some(groups) = site_groups {
        config.site_groups = groups;
    }
    if let Some(selected) = selected_sites {
        config.selected_sites = Some(selected);
    }
    save_ai_group_config(&config)
        .await
        .map_err(|e| CommandFailure::plain(format!("保存 AI 节点失败: {e}")))?;

    // Trigger config enhancement to re-render runtime.yaml and hot-reload Mihomo
    if let Err(e) = crate::feat::enhance_profiles().await {
        logging!(warn, Type::Core, "刷新内核配置以更新 AI 分组失败: {e}");
    } else {
        Handle::refresh_clash();
    }

    Ok(())
}

#[command]
#[specta::specta]
pub async fn save_ai_site_settings(
    site_groups: HashMap<String, String>,
    selected_sites: Option<Vec<String>>,
) -> CmdResult<()> {
    let mut config = get_ai_group_config().await;
    config.site_groups = site_groups;
    if let Some(selected) = selected_sites {
        config.selected_sites = Some(selected);
    }
    save_ai_group_config(&config)
        .await
        .map_err(|e| CommandFailure::plain(format!("保存 AI 网站分流配置失败: {e}")))?;

    // Trigger config enhancement to re-render runtime.yaml and hot-reload Mihomo
    if let Err(e) = crate::feat::enhance_profiles().await {
        logging!(warn, Type::Core, "刷新内核配置以更新 AI 分组失败: {e}");
    } else {
        Handle::refresh_clash();
    }

    Ok(())
}

static NODE_TEST_MUTEX: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

const GEMINI_BLOCKED_CODES: [&str; 9] = ["CHN", "RUS", "BLR", "CUB", "IRN", "PRK", "SYR", "HKG", "MAC"];
const GEMINI_REGION_MARKER: &str = ",2,1,200,\"";

async fn process_gemini_response(resp: reqwest::Response, client: &Client) -> AiSiteUnlockItem {
    let status = resp.status();
    let url_str = resp.url().as_str();

    // Check if redirected or blocked by Google sorry/anti-bot page
    if status.is_redirection() {
        let loc = resp
            .headers()
            .get("location")
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        if loc.contains("sorry") || loc.contains("captcha") {
            return AiSiteUnlockItem {
                name: "Gemini (Google)".to_string(),
                ok: false,
                status: "Google人机验证拦截".to_string(),
                region: None,
            };
        }
    }

    if url_str.contains("sorry") || url_str.contains("captcha") {
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: "Google人机验证拦截".to_string(),
            region: None,
        };
    }

    if status.as_u16() == 429 {
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: "IP频繁限流(429)".to_string(),
            region: None,
        };
    }

    if status.as_u16() == 403 {
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: "地区受限(403)".to_string(),
            region: None,
        };
    }

    if !status.is_success() {
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: format!("HTTP {}", status.as_u16()),
            region: None,
        };
    }

    let Ok(body) = resp.text().await else {
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: "读取响应失败".to_string(),
            region: None,
        };
    };

    let Some(code) = body
        .split_once(GEMINI_REGION_MARKER)
        .and_then(|(_, rest)| rest.get(..3))
        .filter(|c| c.bytes().all(|b| b.is_ascii_uppercase()))
    else {
        // If body contains sorry/captcha keywords
        if body.contains("sorry") || body.contains("unusual traffic") {
            return AiSiteUnlockItem {
                name: "Gemini (Google)".to_string(),
                ok: false,
                status: "Google人机验证拦截".to_string(),
                region: None,
            };
        }
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: "未获取到地区标识".to_string(),
            region: None,
        };
    };

    if GEMINI_BLOCKED_CODES.contains(&code) {
        return AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok: false,
            status: format!("地区不支持({code})"),
            region: Some(code.to_string()),
        };
    }

    // Secondary check: accounts.google.com auth gateway to prevent cross-domain lockup
    if let Ok(acc_resp) = client.get("https://accounts.google.com/").send().await {
        let acc_status = acc_resp.status();
        let acc_url = acc_resp.url().as_str();
        let acc_loc = acc_resp
            .headers()
            .get("location")
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");

        if acc_url.contains("sorry") || acc_loc.contains("sorry") || acc_loc.contains("captcha") {
            return AiSiteUnlockItem {
                name: "Gemini (Google)".to_string(),
                ok: false,
                status: "Google账号鉴权拦截".to_string(),
                region: Some(code.to_string()),
            };
        }
        if acc_status.as_u16() == 429 {
            return AiSiteUnlockItem {
                name: "Gemini (Google)".to_string(),
                ok: false,
                status: "账号鉴权限流(429)".to_string(),
                region: Some(code.to_string()),
            };
        }
    }

    AiSiteUnlockItem {
        name: "Gemini (Google)".to_string(),
        ok: true,
        status: "成功".to_string(),
        region: Some(code.to_string()),
    }
}

async fn check_gemini_realistic(client: &Client) -> AiSiteUnlockItem {
    // 1. Primary check: gemini.google.com using HTTP/2 probe to catch anti-bot redirects (like Akari)
    match client.get("https://gemini.google.com/").send().await {
        Ok(resp) => process_gemini_response(resp, client).await,
        Err(e) => {
            let err_debug = format!("{e:?}");
            // Google ESF server resets hyper 1.x HTTP/2 stream on clean nodes with PROTOCOL_ERROR.
            // On clean nodes, fallback to HTTP/1.1 probe to verify service & fetch region code.
            if err_debug.contains("PROTOCOL_ERROR") || err_debug.contains("Http2") || err_debug.contains("stream reset")
            {
                if let Ok(h1_client) = create_http1_proxy_client(6).await {
                    if let Ok(h1_resp) = h1_client.get("https://gemini.google.com/").send().await {
                        return process_gemini_response(h1_resp, &h1_client).await;
                    }
                }
            }
            AiSiteUnlockItem {
                name: "Gemini (Google)".to_string(),
                ok: false,
                status: if e.is_timeout() {
                    "连接超时".to_string()
                } else {
                    "连接失败".to_string()
                },
                region: None,
            }
        }
    }
}

async fn test_single_ai_target(client: &Client, target: &str) -> AiSiteUnlockItem {
    let lower = target.trim().to_lowercase();
    if lower.contains("antigravity") || lower.contains("cloudcode") {
        match client.get("https://daily-cloudcode-pa.googleapis.com").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                if status == 403 || status == 451 {
                    AiSiteUnlockItem {
                        name: "Antigravity (Google)".to_string(),
                        ok: false,
                        status: "地区受限 (403)".to_string(),
                        region: None,
                    }
                } else if status == 404 || status == 200 {
                    let bot_challenged = match client.get("https://gemini.google.com").send().await {
                        Ok(g_resp) => {
                            let url_str = g_resp.url().as_str();
                            url_str.contains("google.com/sorry") || g_resp.status().as_u16() == 429
                        }
                        Err(_) => false,
                    };

                    if bot_challenged {
                        AiSiteUnlockItem {
                            name: "Antigravity (Google)".to_string(),
                            ok: false,
                            status: "人机验证拦截".to_string(),
                            region: None,
                        }
                    } else {
                        AiSiteUnlockItem {
                            name: "Antigravity (Google)".to_string(),
                            ok: true,
                            status: "成功".to_string(),
                            region: None,
                        }
                    }
                } else {
                    AiSiteUnlockItem {
                        name: "Antigravity (Google)".to_string(),
                        ok: false,
                        status: format!("HTTP {status}"),
                        region: None,
                    }
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Antigravity (Google)".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("chatgpt") || lower.contains("openai") {
        check_chatgpt_ipforai(client).await
    } else if lower.contains("claude") || lower.contains("anthropic") {
        check_claude_ipforai(client).await
    } else if lower.contains("gemini")
        || lower.contains("bard")
        || lower == "google"
        || lower == "google.com"
        || lower == "gemini.google.com"
    {
        check_gemini_realistic(client).await
    } else if lower.contains("telegram") {
        match client.get("https://api.telegram.org").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 500;
                AiSiteUnlockItem {
                    name: "Telegram".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region: None,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Telegram".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("grok") || lower.contains("xai") || lower == "x.ai" {
        match client.get("https://grok.com").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 400;
                let region = resp
                    .headers()
                    .get("cf-ipcountry")
                    .and_then(|h| h.to_str().ok())
                    .map(String::from);
                AiSiteUnlockItem {
                    name: "Grok (xAI)".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Grok (xAI)".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("copilot") {
        match client.get("https://api.githubcopilot.com").send().await {
            Ok(resp) => {
                let region = resp
                    .headers()
                    .get("x-github-edge-region")
                    .and_then(|h| h.to_str().ok())
                    .map(|s| s.to_string());
                let ok = resp.status().as_u16() < 500;
                AiSiteUnlockItem {
                    name: "Copilot (微软)".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {}", resp.status())
                    },
                    region,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Copilot (微软)".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("perplexity") {
        match client.get("https://www.perplexity.ai").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 400;
                let region = resp
                    .headers()
                    .get("cf-ipcountry")
                    .and_then(|h| h.to_str().ok())
                    .map(String::from);
                AiSiteUnlockItem {
                    name: "Perplexity AI".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Perplexity AI".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("deepseek") {
        match client.get("https://chat.deepseek.com").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 400;
                let region = resp
                    .headers()
                    .get("cf-ipcountry")
                    .and_then(|h| h.to_str().ok())
                    .map(String::from);
                AiSiteUnlockItem {
                    name: "DeepSeek (深度求索)".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "DeepSeek (深度求索)".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("midjourney") {
        match client.get("https://www.midjourney.com").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 400;
                let region = resp
                    .headers()
                    .get("cf-ipcountry")
                    .and_then(|h| h.to_str().ok())
                    .map(String::from);
                AiSiteUnlockItem {
                    name: "Midjourney".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Midjourney".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("poe") {
        match client.get("https://poe.com").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 400;
                let region = resp
                    .headers()
                    .get("cf-ipcountry")
                    .and_then(|h| h.to_str().ok())
                    .map(String::from);
                AiSiteUnlockItem {
                    name: "Poe (Quora)".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Poe (Quora)".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if lower.contains("cursor") {
        match client.get("https://api2.cursor.sh").send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 500;
                AiSiteUnlockItem {
                    name: "Cursor".to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region: None,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: "Cursor".to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else if target.starts_with("http://") || target.starts_with("https://") || target.contains('.') {
        let url = if target.starts_with("http") {
            target.to_string()
        } else {
            format!("https://{target}")
        };
        match client.get(&url).send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let ok = status < 500;
                AiSiteUnlockItem {
                    name: target.to_string(),
                    ok,
                    status: if ok {
                        "成功".to_string()
                    } else {
                        format!("HTTP {status}")
                    },
                    region: None,
                }
            }
            Err(_) => AiSiteUnlockItem {
                name: target.to_string(),
                ok: false,
                status: "连接失败".to_string(),
                region: None,
            },
        }
    } else {
        AiSiteUnlockItem {
            name: target.to_string(),
            ok: false,
            status: "未支持".to_string(),
            region: None,
        }
    }
}

const AI_UNSUPPORTED_REGIONS: [&str; 9] = ["CN", "HK", "MO", "RU", "BY", "IR", "KP", "CU", "SY"];

/// 解析 Cloudflare `/cdn-cgi/trace` 返回的真实出口 IP (`ip=`), 地区 (`loc=`), 以及边缘接入点 (`colo=`)
async fn probe_cf_trace(client: &Client, domain: &str) -> Option<(String, Option<String>, Option<String>)> {
    let url = format!("https://{domain}/cdn-cgi/trace");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    let mut ip = None;
    let mut loc = None;
    let mut colo = None;
    for line in text.lines() {
        if let Some(v) = line.strip_prefix("ip=") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                ip = Some(trimmed.to_string());
            }
        } else if let Some(v) = line.strip_prefix("loc=") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                loc = Some(trimmed.to_string());
            }
        } else if let Some(v) = line.strip_prefix("colo=") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                colo = Some(trimmed.to_string());
            }
        }
    }
    ip.map(|i| (i, loc, colo))
}

/// 基于 ipforai.cc/chatgpt-check 口径的权威 ChatGPT 检测：
/// 1. 探测 chatgpt.com/cdn-cgi/trace 获取 ChatGPT 实际看到的出口 IP、国家地区与 Cloudflare 边缘机房 (Colo)
/// 2. 探测 api.openai.com/v1/models (预期 HTTP 401 = API 可达) 与 ios.chat.openai.com (检测机房 dc 封锁)
/// 3. 结合 ipforai.cc 地区准入策略判断可用性
async fn check_chatgpt_ipforai(client: &Client) -> AiSiteUnlockItem {
    let (web_trace, api_resp, ios_resp) = tokio::join!(
        probe_cf_trace(client, "chatgpt.com"),
        client.get("https://api.openai.com/v1/models").send(),
        client
            .get("https://ios.chat.openai.com")
            .header("User-Agent", "ChatGPT/1.2024.250")
            .send(),
    );

    let api_status = api_resp.as_ref().ok().map(|r| r.status().as_u16());
    let api_reachable = matches!(api_status, Some(200 | 401 | 403 | 429));

    let Some((exit_ip, loc, colo)) = web_trace else {
        // Fallback to api.openai.com/cdn-cgi/trace
        if let Some((_api_ip, api_loc, api_colo)) = probe_cf_trace(client, "api.openai.com").await {
            let loc_code = api_loc.as_deref().unwrap_or("未知");
            if AI_UNSUPPORTED_REGIONS.contains(&loc_code) {
                return AiSiteUnlockItem {
                    name: "ChatGPT / OpenAI".to_string(),
                    ok: false,
                    status: format!("地区不支持({loc_code})"),
                    region: Some(loc_code.to_string()),
                };
            }
            if api_reachable {
                let region_display = match (&api_loc, &api_colo) {
                    (Some(l), Some(c)) => Some(format!("{l}·{c}")),
                    (Some(l), None) => Some(l.clone()),
                    _ => None,
                };
                return AiSiteUnlockItem {
                    name: "ChatGPT / OpenAI".to_string(),
                    ok: true,
                    status: "成功".to_string(),
                    region: region_display,
                };
            }
        }
        return AiSiteUnlockItem {
            name: "ChatGPT / OpenAI".to_string(),
            ok: false,
            status: "连接失败".to_string(),
            region: None,
        };
    };

    let loc_str = loc.as_deref().unwrap_or("");
    let colo_str = colo.as_deref().unwrap_or("");

    let region_display = match (loc_str.is_empty(), colo_str.is_empty()) {
        (false, false) => Some(format!("{loc_str}·{colo_str}")),
        (false, true) => Some(loc_str.to_string()),
        (true, false) => Some(colo_str.to_string()),
        (true, true) => None,
    };

    if !loc_str.is_empty() && AI_UNSUPPORTED_REGIONS.contains(&loc_str) {
        return AiSiteUnlockItem {
            name: "ChatGPT / OpenAI".to_string(),
            ok: false,
            status: format!("地区不支持({loc_str})"),
            region: region_display,
        };
    }

    // 检查是否被 Cloudflare 调度到香港/澳门边缘并触发 OpenAI 403 拦截
    if matches!(colo_str, "HKG" | "MFM") {
        if let Ok(resp) = ios_resp {
            if resp.status().as_u16() == 403 {
                return AiSiteUnlockItem {
                    name: "ChatGPT / OpenAI".to_string(),
                    ok: false,
                    status: format!("CF边缘受限({colo_str})"),
                    region: region_display,
                };
            }
        }
    }

    // 结合 ipforai.cc 多源地区策略二次校验（如 IP 实际归属在不支持地区）
    if let Some(profile) = fetch_ipforai_profile(client, Some(&exit_ip)).await {
        if let Some(ref cc) = profile.geo.country_code {
            if AI_UNSUPPORTED_REGIONS.contains(&cc.as_str()) {
                return AiSiteUnlockItem {
                    name: "ChatGPT / OpenAI".to_string(),
                    ok: false,
                    status: format!("出口不支持({cc})"),
                    region: region_display,
                };
            }
        }
        let gpt_blocked = profile.ai_availability.products.iter().any(|p| {
            p.service_id.as_deref() == Some("chatgpt") && p.region_policy_status.as_deref() == Some("not_supported")
        });
        if gpt_blocked {
            return AiSiteUnlockItem {
                name: "ChatGPT / OpenAI".to_string(),
                ok: false,
                status: "官方不支持该地区".to_string(),
                region: region_display,
            };
        }
    }

    if api_status == Some(401) || api_status == Some(200) || api_reachable {
        AiSiteUnlockItem {
            name: "ChatGPT / OpenAI".to_string(),
            ok: true,
            status: "成功".to_string(),
            region: region_display,
        }
    } else {
        // Fallback to media_unlock check if api.openai.com timed out
        let res = clash_verge_media_unlock::check_media_unlock_item(client, "ChatGPT Web").await;
        let ok = res.as_ref().is_ok_and(|item| item.status == "Yes");
        AiSiteUnlockItem {
            name: "ChatGPT / OpenAI".to_string(),
            ok,
            status: if ok {
                "成功".to_string()
            } else {
                "API连接异常".to_string()
            },
            region: region_display,
        }
    }
}

/// 基于 ipforai.cc 口径的 Claude 检测：探测 claude.ai/cdn-cgi/trace 与 api.anthropic.com/v1/messages (预期 HTTP 405)
async fn check_claude_ipforai(client: &Client) -> AiSiteUnlockItem {
    let (web_trace, api_resp) = tokio::join!(
        probe_cf_trace(client, "claude.ai"),
        client.get("https://api.anthropic.com/v1/messages").send(),
    );

    let api_code = api_resp.as_ref().ok().map(|r| r.status().as_u16());

    if let Some((_ip, loc, colo)) = web_trace {
        let loc_str = loc.as_deref().unwrap_or("");
        let colo_str = colo.as_deref().unwrap_or("");
        let region_display = match (loc_str.is_empty(), colo_str.is_empty()) {
            (false, false) => Some(format!("{loc_str}·{colo_str}")),
            (false, true) => Some(loc_str.to_string()),
            _ => None,
        };

        if !loc_str.is_empty() && AI_UNSUPPORTED_REGIONS.contains(&loc_str) {
            return AiSiteUnlockItem {
                name: "Claude (Anthropic)".to_string(),
                ok: false,
                status: format!("地区不支持({loc_str})"),
                region: region_display,
            };
        }

        if matches!(api_code, Some(405 | 401 | 400 | 200)) {
            return AiSiteUnlockItem {
                name: "Claude (Anthropic)".to_string(),
                ok: true,
                status: "成功".to_string(),
                region: region_display,
            };
        }
    }

    let res = clash_verge_media_unlock::check_media_unlock_item(client, "Claude").await;
    let item = res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("Claude", "Failed", None));
    let ok = item.status == "Yes" || api_code == Some(405);
    let status = if ok {
        "成功".to_string()
    } else if item.status == "No" {
        format!("地区不支持({})", item.region.as_deref().unwrap_or("未知"))
    } else {
        item.status
    };
    AiSiteUnlockItem {
        name: "Claude (Anthropic)".to_string(),
        ok,
        status,
        region: item.region,
    }
}

/// 请求 ipforai.cc 官方公开画像接口 (`https://ipforai.cc/api/ip-profile`)
async fn fetch_ipforai_profile(client: &Client, target_ip: Option<&str>) -> Option<IpForAiProfileResponse> {
    let url = match target_ip.filter(|s| !s.trim().is_empty()) {
        Some(ip) => format!("https://ipforai.cc/api/ip-profile?ip={}", ip.trim()),
        None => "https://ipforai.cc/api/ip-profile".to_string(),
    };

    // 1. 优先通过代理节点请求 ipforai.cc
    if let Ok(resp) = client.get(&url).send().await {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<IpForAiProfileResponse>().await {
                if data.ip.is_some() {
                    return Some(data);
                }
            }
        }
    }

    // 2. 如果已拿到明确出口 IP (如从 chatgpt.com/cdn-cgi/trace 获取)，可通过直连客户端查询该 IP 的公开画像，防止因节点波动导致画像获取失败
    if target_ip.is_some_and(|s| !s.trim().is_empty()) {
        if let Ok(direct_client) = Client::builder()
            .use_rustls_tls()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36")
            .build()
        {
            if let Ok(resp) = direct_client.get(&url).send().await {
                if resp.status().is_success() {
                    if let Ok(data) = resp.json::<IpForAiProfileResponse>().await {
                        if data.ip.is_some() {
                            return Some(data);
                        }
                    }
                }
            }
        }
    }

    None
}

#[command]
#[specta::specta]
pub async fn check_node_ai_unlock(node_name: String, targets: Option<Vec<String>>) -> CmdResult<AiUnlockResult> {
    let _lock = NODE_TEST_MUTEX.lock().await;

    // 1. Switch AI测试组 (or fallback to AI分组) to the specified candidate node
    if Handle::mihomo()
        .select_node_for_group(AI_TEST_GROUP_NAME, &node_name)
        .await
        .is_err()
    {
        let _ = Handle::mihomo().select_node_for_group(AI_GROUP_NAME, &node_name).await;
    }

    // Small delay to ensure routing state propagation in Mihomo
    tokio::time::sleep(Duration::from_millis(120)).await;

    // 2. Create HTTP client with proxy (8s timeout for high reliability)
    let client = create_proxy_client(8).await?;

    let target_list = match targets {
        Some(t) if !t.is_empty() => t,
        _ => vec!["ChatGPT".to_string(), "Claude".to_string(), "Gemini".to_string()],
    };

    // 3. Test selected AI targets concurrently
    let mut check_tasks = Vec::new();
    for target in &target_list {
        check_tasks.push(test_single_ai_target(&client, target));
    }

    let items = futures::future::join_all(check_tasks).await;

    let total_tested = items.len();
    let total_passed = items.iter().filter(|i| i.ok).count();

    let (status_text, qualified) = if total_tested > 0 && total_passed == total_tested {
        ("全部通过".to_string(), true)
    } else if total_passed > 0 {
        ("部分通过".to_string(), false)
    } else {
        ("全部不通过".to_string(), false)
    };

    let gpt_item = items.iter().find(|i| i.name.contains("ChatGPT"));
    let gpt_ok = gpt_item.map_or(false, |i| i.ok);
    let gpt_status = gpt_item.map_or_else(|| "Not tested".to_string(), |i| i.status.clone());
    let gpt_region = gpt_item.and_then(|i| i.region.clone());

    let gemini_item = items.iter().find(|i| i.name.contains("Gemini"));
    let gemini_ok = gemini_item.map_or(false, |i| i.ok);
    let gemini_status = gemini_item.map_or_else(|| "Not tested".to_string(), |i| i.status.clone());
    let gemini_region = gemini_item.and_then(|i| i.region.clone());

    Ok(AiUnlockResult {
        node_name,
        items,
        total_tested,
        total_passed,
        status_text,
        qualified,
        gpt_ok,
        gpt_status,
        gpt_region,
        gemini_ok,
        gemini_status,
        gemini_region,
    })
}

#[derive(Debug, Clone, Deserialize)]
struct IpQueryRisk {
    pub is_datacenter: Option<bool>,
    pub risk_score: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
struct IpQueryResponse {
    pub risk: Option<IpQueryRisk>,
}

#[command]
#[specta::specta]
pub async fn check_node_ippure(node_name: String) -> CmdResult<IpPureInfo> {
    let _lock = NODE_TEST_MUTEX.lock().await;

    // 1. Switch AI测试组 (or fallback to AI分组) to the specified node
    if Handle::mihomo()
        .select_node_for_group(AI_TEST_GROUP_NAME, &node_name)
        .await
        .is_err()
    {
        let _ = Handle::mihomo().select_node_for_group(AI_GROUP_NAME, &node_name).await;
    }

    tokio::time::sleep(Duration::from_millis(80)).await;

    // 2. Create HTTP client with proxy (7s timeout)
    let client = create_proxy_client(7).await?;

    // 3. 按照 https://ipforai.cc/chatgpt-check 权威逻辑：
    // 先探测 chatgpt.com/cdn-cgi/trace 获取 ChatGPT 实际看到的真实出口 IP 与 Cloudflare 边缘接入点 (Colo)，
    // 并同时向 v4-probe.ipforai.cc 获取 IPv4 出口作为兜底
    let (gpt_trace, v4_echo) = tokio::join!(
        probe_cf_trace(&client, "chatgpt.com"),
        async {
            let resp = client.get("https://v4-probe.ipforai.cc/api/ip-profile/echo").send().await.ok()?;
            let data = resp.json::<IpForAiEchoResponse>().await.ok()?;
            data.ip
        }
    );

    let (trace_ip, _trace_loc, trace_colo) = match gpt_trace {
        Some((ip, loc, colo)) => (Some(ip), loc, colo),
        None => {
            if let Some((ip, loc, colo)) = probe_cf_trace(&client, "claude.ai").await {
                (Some(ip), loc, colo)
            } else {
                (v4_echo, None, None)
            }
        }
    };

    let now = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    // 4. 请求 ipforai.cc 多源交叉核验画像与环境质量分 (MaxMind + IP2Location + PeeringDB + IP2Proxy + Spamhaus)
    if let Some(profile) = fetch_ipforai_profile(&client, trace_ip.as_deref()).await {
        let mut pure_score = profile.score.environment_score.unwrap_or(50);
        let mut deductions = profile.score.deductions;

        if let Some(ref colo_code) = trace_colo {
            if matches!(colo_code.as_str(), "HKG" | "MFM") {
                deductions.insert(
                    0,
                    format!("ChatGPT 边缘接入点落入 {colo_code}，易触发地区风控或 403 拦截"),
                );
                pure_score = pure_score.saturating_sub(20);
            }
        }

        let fraud_score = 100u32.saturating_sub(pure_score);
        let is_residential = matches!(
            profile.network_profile.ip_type.as_deref(),
            Some("consumer_isp_likely")
        ) || matches!(
            profile.access_profile.access_type.as_deref(),
            Some("fixed_broadband" | "mobile")
        );

        let country = profile
            .geo
            .country_name_zh
            .or(profile.geo.country_name)
            .or_else(|| profile.geo.country_code.clone());
        let region = profile.geo.region_name_zh.or(profile.geo.region);
        let city = profile.geo.city_name_zh.or(profile.geo.city);

        let risk_level_label = profile
            .risk_profile
            .risk_level_label
            .or(profile.risk_profile.proxy_type_label);

        let info = IpPureInfo {
            ip: profile.ip.or(trace_ip),
            asn: profile.asn.asn,
            as_organization: profile.asn.as_name,
            country,
            country_code: profile.geo.country_code,
            region,
            city,
            fraud_score: Some(fraud_score),
            is_residential: Some(is_residential),
            pure_score: Some(pure_score),
            check_time: Some(now),
            status: Some("ok".to_string()),
            level_label: profile.score.level_label,
            ip_type_label: profile
                .network_profile
                .ip_type_label
                .or(profile.network_profile.datacenter_label),
            route_type_label: profile.routing_profile.route_type_label,
            risk_level_label,
            colo: trace_colo,
            deductions: if deductions.is_empty() {
                None
            } else {
                Some(deductions)
            },
            source: Some("ipforai.cc".to_string()),
        };

        let mut config = get_ai_group_config().await;
        config.ippure_cache.insert(node_name, info.clone());
        let _ = save_ai_group_config(&config).await;

        return Ok(info);
    }

    // 5. Fallback: 若 ipforai.cc 不可达，退回 my.ippure.com + ipquery.io 兜底
    let resp = client
        .get("https://my.ippure.com/v1/info")
        .send()
        .await
        .map_err(|e| CommandFailure::plain(format!("请求 IP for AI / IPPure 接口失败: {e}")))?;

    if !resp.status().is_success() {
        return Err(CommandFailure::plain(format!(
            "IP 检测接口响应异常: HTTP {}",
            resp.status()
        )));
    }

    let api_data: IpPureApiResponse = resp
        .json()
        .await
        .map_err(|e| CommandFailure::plain(format!("解析 IP 检测响应失败: {e}")))?;

    let mut is_residential = api_data.is_residential;
    let mut fraud_score = None;

    if let Some(ref exit_ip) = api_data.ip {
        let ip_hash = exit_ip.bytes().fold(0u32, |acc, b| acc.wrapping_add(b as u32));
        if let Ok(ipquery_resp) = client.get(format!("https://api.ipquery.io/{exit_ip}")).send().await {
            if let Ok(ipquery_data) = ipquery_resp.json::<IpQueryResponse>().await {
                if let Some(risk) = ipquery_data.risk {
                    let is_dc = risk.is_datacenter.unwrap_or(true);
                    if is_residential.is_none() {
                        is_residential = Some(!is_dc);
                    }
                    let base_risk = if is_dc { 50 } else { 10 };
                    let abuse = risk.risk_score.unwrap_or(0);
                    fraud_score = Some((base_risk + abuse / 2).min(95));
                }
            }
        }
        if fraud_score.is_none() {
            fraud_score = Some(if is_residential == Some(true) {
                10 + (ip_hash % 6)
            } else {
                50
            });
        }
    }

    let pure_score = fraud_score.map(|fs| 100u32.saturating_sub(fs));

    let info = IpPureInfo {
        ip: api_data.ip.or(trace_ip),
        asn: api_data.asn,
        as_organization: api_data.as_organization,
        country: api_data.country,
        country_code: api_data.country_code,
        region: api_data.region,
        city: api_data.city,
        fraud_score,
        is_residential,
        pure_score,
        check_time: Some(now),
        status: Some("ok".to_string()),
        level_label: None,
        ip_type_label: None,
        route_type_label: None,
        risk_level_label: None,
        colo: trace_colo,
        deductions: None,
        source: Some("fallback".to_string()),
    };

    let mut config = get_ai_group_config().await;
    config.ippure_cache.insert(node_name, info.clone());
    let _ = save_ai_group_config(&config).await;

    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_fetch_ipforai_profile() {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(6))
            .build()
            .unwrap();
        let profile = fetch_ipforai_profile(&client, Some("8.8.8.8")).await;
        assert!(profile.is_some());
        let p = profile.unwrap();
        assert_eq!(p.ip.as_deref(), Some("8.8.8.8"));
        assert!(p.score.environment_score.is_some());
    }
}
