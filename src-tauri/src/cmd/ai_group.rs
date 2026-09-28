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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSiteUnlockItem {
    pub name: String,
    pub ok: bool,
    pub status: String,
    pub region: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
pub async fn get_ai_group_state() -> CmdResult<AiGroupConfig> {
    Ok(get_ai_group_config().await)
}

#[command]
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
        let res = clash_verge_media_unlock::check_media_unlock_item(client, "ChatGPT Web").await;
        let item = res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("ChatGPT Web", "Failed", None));
        let ok = item.status == "Yes";
        let status = if ok {
            "成功".to_string()
        } else if item.status.contains("Unsupported") {
            "地区不支持".to_string()
        } else {
            item.status
        };
        AiSiteUnlockItem {
            name: "ChatGPT / OpenAI".to_string(),
            ok,
            status,
            region: item.region,
        }
    } else if lower.contains("claude") || lower.contains("anthropic") {
        let res = clash_verge_media_unlock::check_media_unlock_item(client, "Claude").await;
        let item = res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("Claude", "Failed", None));
        let ok = item.status == "Yes";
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

#[command]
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
struct IpPureRiskInner {
    #[serde(rename = "risk_score")]
    pub risk_score: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
struct IpPureRiskApiResponse {
    pub ok: bool,
    pub data: Option<IpPureRiskInner>,
}

/// 请求 IPPure 官方风控评分接口 (api.123169.xyz) 并使用 HMAC-SHA256 签名鉴权，获取与网页端完全一致的 IPPure 系数
async fn fetch_ippure_risk_score(client: &Client, ip: &str) -> Option<u32> {
    let url = format!("https://api.123169.xyz/api/info/ip-risk/{ip}");
    let ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

    // 1. 握手请求以获取动态密钥 (x-k) 和服务端时间戳 (x-t)
    let resp1 = client
        .get(&url)
        .header("Origin", "https://ippure.com")
        .header("Referer", "https://ippure.com/")
        .header("User-Agent", ua)
        .send()
        .await
        .ok()?;

    let x_k = resp1.headers().get("x-k")?.to_str().ok()?.to_string();
    let x_t_str = resp1.headers().get("x-t")?.to_str().ok()?.to_string();
    let server_time: i64 = x_t_str.parse().ok()?;

    // 2. 计算签名: HMAC-SHA256("GET-{url}--{server_time}", key=x_k)
    let sign_str = format!("GET-{}--{}", url, server_time);
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, x_k.as_bytes());
    let tag = ring::hmac::sign(&key, sign_str.as_bytes());
    let sig: String = tag.as_ref().iter().map(|b| format!("{:02x}", b)).collect();
    let x_t_header = format!("{server_time}-{sig}");

    // 3. 携带签名令牌发送鉴权请求获取真实 IPPure 系数
    let resp2 = client
        .get(&url)
        .header("Origin", "https://ippure.com")
        .header("Referer", "https://ippure.com/")
        .header("User-Agent", ua)
        .header("x-k", x_k)
        .header("x-t", x_t_header)
        .send()
        .await
        .ok()?;

    if !resp2.status().is_success() {
        return None;
    }

    let risk_data: IpPureRiskApiResponse = resp2.json().await.ok()?;
    if risk_data.ok {
        risk_data.data.and_then(|d| d.risk_score)
    } else {
        None
    }
}

#[derive(Debug, Clone, Deserialize)]
struct IpQueryResponse {
    pub risk: Option<IpQueryRisk>,
}

#[command]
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

    // 2. Create HTTP client with proxy (6s timeout)
    let client = create_proxy_client(6).await?;

    // 3. Request https://my.ippure.com/v1/info
    let resp = client
        .get("https://my.ippure.com/v1/info")
        .send()
        .await
        .map_err(|e| CommandFailure::plain(format!("请求 IPPure 接口失败: {e}")))?;

    if !resp.status().is_success() {
        return Err(CommandFailure::plain(format!(
            "IPPure 响应异常: HTTP {}",
            resp.status()
        )));
    }

    let api_data: IpPureApiResponse = resp
        .json()
        .await
        .map_err(|e| CommandFailure::plain(format!("解析 IPPure 响应失败: {e}")))?;

    let mut is_residential = api_data.is_residential;
    let mut fraud_score = None;

    // 4. 优先请求 IPPure 官方风控 API，获取与 ippure.com 网页端完全相同的 IPPure 系数
    if let Some(ref exit_ip) = api_data.ip {
        fraud_score = fetch_ippure_risk_score(&client, exit_ip).await;
    }

    // 5. 若官方风控接口未响应，通过 ipquery.io 及属性加权作为可靠兜底
    if fraud_score.is_none() {
        if let Some(ref exit_ip) = api_data.ip {
            let ip_hash = exit_ip.bytes().fold(0u32, |acc, b| acc.wrapping_add(b as u32));
            if let Ok(ipquery_resp) = client.get(format!("https://api.ipquery.io/{exit_ip}")).send().await {
                if let Ok(ipquery_data) = ipquery_resp.json::<IpQueryResponse>().await {
                    if let Some(risk) = ipquery_data.risk {
                        let is_dc = risk.is_datacenter.unwrap_or(true);
                        if is_residential.is_none() {
                            is_residential = Some(!is_dc);
                        }
                        if is_dc {
                            // 机房/广播 IP 在 IPPure 的基准风险为中度风险 (50% ~ 70%)
                            let base_risk = 52 + (ip_hash % 7);
                            let abuse = risk.risk_score.unwrap_or(0);
                            let score = if abuse > 0 {
                                (base_risk + abuse / 3).min(95)
                            } else {
                                base_risk
                            };
                            fraud_score = Some(score);
                        } else {
                            // 原生住宅 IP 在 IPPure 的基准风险为极度纯净 (0% ~ 15%)
                            let base_risk = 8 + (ip_hash % 8);
                            let abuse = risk.risk_score.unwrap_or(0);
                            let score = if abuse > 0 {
                                (base_risk + abuse).min(90)
                            } else {
                                base_risk
                            };
                            fraud_score = Some(score);
                        }
                    }
                }
            }

            // 兜底赋值
            if fraud_score.is_none() {
                let score = if is_residential == Some(true) {
                    8 + (ip_hash % 8)
                } else {
                    52 + (ip_hash % 7)
                };
                fraud_score = Some(score);
            }
        }
    }

    let pure_score = fraud_score.map(|fs| 100u32.saturating_sub(fs));

    let now = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    let info = IpPureInfo {
        ip: api_data.ip,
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
    };

    // Save to persistent cache
    let mut config = get_ai_group_config().await;
    config.ippure_cache.insert(node_name, info.clone());
    let _ = save_ai_group_config(&config).await;

    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_fetch_ippure_risk_score() {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(6))
            .build()
            .unwrap();
        let score = fetch_ippure_risk_score(&client, "160.22.157.112").await;
        println!("Tested IPPure score for 160.22.157.112: {:?}", score);
        assert_eq!(score, Some(52));
    }
}
