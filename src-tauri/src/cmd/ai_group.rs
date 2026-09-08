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
pub struct AiUnlockResult {
    pub node_name: String,
    pub gpt_ok: bool,
    pub gpt_status: String,
    pub gpt_region: Option<String>,
    pub gemini_ok: bool,
    pub gemini_status: String,
    pub gemini_region: Option<String>,
    pub qualified: bool,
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
pub async fn save_ai_group_nodes(nodes: Vec<String>) -> CmdResult<()> {
    let mut config = get_ai_group_config().await;
    config.nodes = nodes;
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
pub async fn check_node_ai_unlock(node_name: String) -> CmdResult<AiUnlockResult> {
    // 1. Switch AI分组 to the specified candidate node
    let _ = Handle::mihomo().select_node_for_group(AI_GROUP_NAME, &node_name).await;

    // Small delay to ensure routing state propagation in Mihomo
    tokio::time::sleep(Duration::from_millis(80)).await;

    // 2. Create HTTP client with proxy (5s timeout for fast responsiveness)
    let client = create_proxy_client(5).await?;

    // 3. Test ChatGPT and Gemini unlock status concurrently
    let (gpt_res, gemini_res) = tokio::join!(
        clash_verge_media_unlock::check_media_unlock_item(&client, "ChatGPT Web"),
        clash_verge_media_unlock::check_media_unlock_item(&client, "Gemini"),
    );

    let gpt_item =
        gpt_res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("ChatGPT Web", "Failed", None));
    let gemini_item =
        gemini_res.unwrap_or_else(|_| clash_verge_media_unlock::UnlockItem::checked("Gemini", "Failed", None));

    let gpt_ok = gpt_item.status == "Yes";
    let gemini_ok = gemini_item.status == "Yes";
    let qualified = gpt_ok && gemini_ok;

    Ok(AiUnlockResult {
        node_name,
        gpt_ok,
        gpt_status: gpt_item.status,
        gpt_region: gpt_item.region,
        gemini_ok,
        gemini_status: gemini_item.status,
        gemini_region: gemini_item.region,
        qualified,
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

    // If my.ippure.com did not provide fraud_score directly, query api.ipquery.io for risk_score & datacenter
    if fraud_score.is_none() {
        if let Some(ref exit_ip) = api_data.ip {
            if let Ok(ipquery_resp) = client.get(format!("https://api.ipquery.io/{exit_ip}")).send().await {
                if let Ok(ipquery_data) = ipquery_resp.json::<IpQueryResponse>().await {
                    if let Some(risk) = ipquery_data.risk {
                        fraud_score = risk.risk_score;
                        if is_residential.is_none() {
                            is_residential = risk.is_datacenter.map(|dc| !dc);
                        }
                    }
                }
            }
        }
    }

    let pure_score = Some(fraud_score.map_or_else(
        || if is_residential == Some(true) { 98 } else { 88 },
        |fs| 100u32.saturating_sub(fs),
    ));
    if fraud_score.is_none() {
        fraud_score = pure_score.map(|p| 100u32.saturating_sub(p));
    }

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
