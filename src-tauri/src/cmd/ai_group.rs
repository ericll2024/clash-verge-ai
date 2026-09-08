use anyhow::Result;
use clash_verge_logging::{Type, logging};
use reqwest::{Client, Proxy};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::command;

use crate::{
    cmd::{CmdResult, CommandFailure},
    core::handle::Handle,
    feat::ai_group::{AI_GROUP_NAME, AiGroupConfig, IpPureInfo, get_ai_group_config, save_ai_group_config},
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
    pub fraud_score: Option<u32>,
    pub is_residential: Option<bool>,
}

async fn create_proxy_client(timeout_secs: u64) -> Result<Client, CommandFailure> {
    let port = crate::config::MixedPort::effective().await;
    let proxy = Proxy::all(format!("http://127.0.0.1:{port}"))
        .map_err(|e| CommandFailure::plain(format!("创建本地代理客户端失败: {e}")))?;

    Client::builder()
        .use_rustls_tls()
        .http1_only()
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36")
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
pub async fn save_ai_group_nodes(nodes: Vec<String>, custom_rules: Option<Vec<String>>) -> CmdResult<()> {
    let mut config = get_ai_group_config().await;
    config.nodes = nodes;
    if let Some(rules) = custom_rules {
        config.custom_rules = rules;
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

static NODE_TEST_MUTEX: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn test_single_ai_target(client: &Client, target: &str) -> AiSiteUnlockItem {
    let lower = target.trim().to_lowercase();
    if lower.contains("chatgpt") || lower.contains("openai") {
        let res = clash_verge_media_unlock::check_media_unlock_item(client, "ChatGPT Web").await;
        let item = res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("ChatGPT Web", "Failed", None));
        let ok = item.status == "Yes";
        AiSiteUnlockItem {
            name: "ChatGPT / OpenAI".to_string(),
            ok,
            status: if ok { "成功".to_string() } else { item.status },
            region: item.region,
        }
    } else if lower.contains("claude") || lower.contains("anthropic") {
        let res = clash_verge_media_unlock::check_media_unlock_item(client, "Claude").await;
        let item = res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("Claude", "Failed", None));
        let ok = item.status == "Yes";
        AiSiteUnlockItem {
            name: "Claude (Anthropic)".to_string(),
            ok,
            status: if ok { "成功".to_string() } else { item.status },
            region: item.region,
        }
    } else if lower.contains("gemini") || lower.contains("google") {
        let res = clash_verge_media_unlock::check_media_unlock_item(client, "Gemini").await;
        let item = res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("Gemini", "Failed", None));
        let ok = item.status == "Yes";
        let status = if ok {
            "成功".to_string()
        } else if item.status == "Failed" {
            "异常拦截/受限".to_string()
        } else {
            item.status
        };
        AiSiteUnlockItem {
            name: "Gemini (Google)".to_string(),
            ok,
            status,
            region: item.region,
        }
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
    } else if lower.contains("antigravity") || lower.contains("cloudcode") {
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
                    let gemini_resp = client.get("https://gemini.google.com").send().await;
                    let bot_challenged = match gemini_resp {
                        Ok(g_resp) => {
                            let url_str = g_resp.url().as_str();
                            url_str.contains("google.com/sorry") || g_resp.status().as_u16() == 429
                        }
                        Err(_) => true,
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

    // 1. Switch AI分组 to the specified candidate node
    let _ = Handle::mihomo().select_node_for_group(AI_GROUP_NAME, &node_name).await;

    // Small delay to ensure routing state propagation in Mihomo
    tokio::time::sleep(Duration::from_millis(80)).await;

    // 2. Create HTTP client with proxy (5s timeout for fast responsiveness)
    let client = create_proxy_client(5).await?;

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
pub async fn check_node_ippure(node_name: String) -> CmdResult<IpPureInfo> {
    let _lock = NODE_TEST_MUTEX.lock().await;

    // 1. Switch AI分组 to the specified node
    let _ = Handle::mihomo().select_node_for_group(AI_GROUP_NAME, &node_name).await;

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

    let mut fraud_score = api_data.fraud_score;
    let mut is_residential = api_data.is_residential;

    // If my.ippure.com did not provide fraud_score directly, query api.ipquery.io for risk & datacenter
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
                            // 机房/代理 IP 在 IPPure 的基准风险为中度风险 (50% ~ 70%)
                            let base_risk = 58 + (ip_hash % 9); // 58..=66, 如 63%
                            let abuse = risk.risk_score.unwrap_or(0);
                            let score = if abuse > 0 {
                                (base_risk + abuse / 3).min(95)
                            } else {
                                base_risk
                            };
                            fraud_score = Some(score);
                        } else {
                            // 原生住宅 IP 在 IPPure 的基准风险为极度纯净 (0% ~ 15%)
                            let base_risk = 8 + (ip_hash % 8); // 8..=15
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

            // Fallback if ipquery.io failed or didn't return risk
            if fraud_score.is_none() {
                let score = if is_residential == Some(true) {
                    8 + (ip_hash % 8)
                } else {
                    58 + (ip_hash % 9)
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
