use anyhow::Result;
use clash_verge_logging::{Type, logging};
use serde::{Deserialize, Serialize};
use serde_yaml_ng::{Mapping, Value};
use std::collections::{HashMap, HashSet};
use tokio::fs;

use crate::utils::dirs;

pub const AI_GROUP_NAME: &str = "AI分组";
pub const AI_TEST_GROUP_NAME: &str = "AI测试组";
pub const AI_TEST_PORT: u16 = 7899;

#[derive(Debug, Clone, Serialize, Deserialize, Default, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IpPureInfo {
    pub ip: Option<String>,
    pub asn: Option<u32>,
    pub as_organization: Option<String>,
    pub country: Option<String>,
    pub country_code: Option<String>,
    pub region: Option<String>,
    pub city: Option<String>,
    pub fraud_score: Option<u32>,
    pub is_residential: Option<bool>,
    pub pure_score: Option<u32>,
    pub check_time: Option<String>,
    pub status: Option<String>,
    #[serde(default)]
    pub level_label: Option<String>,
    #[serde(default)]
    pub ip_type_label: Option<String>,
    #[serde(default)]
    pub route_type_label: Option<String>,
    #[serde(default)]
    pub risk_level_label: Option<String>,
    #[serde(default)]
    pub colo: Option<String>,
    #[serde(default)]
    pub deductions: Option<Vec<String>>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AiGroupConfig {
    pub enabled: bool,
    pub nodes: Vec<String>,
    #[serde(default)]
    pub manual_nodes: Vec<String>,
    pub ippure_cache: HashMap<String, IpPureInfo>,
    #[serde(default)]
    pub custom_rules: Vec<String>,
    #[serde(default)]
    pub site_groups: HashMap<String, String>,
    #[serde(default)]
    pub selected_sites: Option<Vec<String>>,
}

impl Default for AiGroupConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            nodes: Vec::new(),
            manual_nodes: Vec::new(),
            ippure_cache: HashMap::new(),
            custom_rules: Vec::new(),
            site_groups: HashMap::new(),
            selected_sites: None,
        }
    }
}

pub async fn get_ai_group_config() -> AiGroupConfig {
    let Ok(dir) = dirs::app_home_dir() else {
        return AiGroupConfig::default();
    };
    let path = dir.join("ai_group.json");
    if !path.exists() {
        return AiGroupConfig::default();
    }
    match fs::read_to_string(&path).await {
        Ok(content) => serde_json::from_str(&content).unwrap_or_default(),
        Err(_) => AiGroupConfig::default(),
    }
}

pub async fn save_ai_group_config(config: &AiGroupConfig) -> Result<()> {
    let dir = dirs::app_home_dir()?;
    let path = dir.join("ai_group.json");
    let json = serde_json::to_string_pretty(config)?;
    fs::write(path, json).await?;
    Ok(())
}

/// Injects AI proxy group and AI-specific rules into the runtime Clash configuration.
pub async fn enhance_ai_group(mut config: Mapping) -> Mapping {
    let ai_config = get_ai_group_config().await;
    if !ai_config.enabled {
        return config;
    }

    // 1. Collect all known proxy names from config
    let all_proxy_names: Vec<String> = config
        .get("proxies")
        .and_then(Value::as_sequence)
        .map(|seq| {
            seq.iter()
                .filter_map(|item| {
                    if let Value::Mapping(map) = item {
                        map.get("name").and_then(Value::as_str).map(String::from)
                    } else if let Value::String(s) = item {
                        Some(s.clone())
                    } else {
                        None
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    // Collect all provider names from proxy-providers
    let all_provider_names: Vec<String> = config
        .get("proxy-providers")
        .and_then(Value::as_mapping)
        .map(|map| map.keys().filter_map(Value::as_str).map(String::from).collect())
        .unwrap_or_default();

    let all_proxy_set: HashSet<&str> = all_proxy_names.iter().map(|s| s.as_str()).collect();

    // Valid nodes configured by user (tested nodes + manually added nodes)
    let mut combined_nodes = ai_config.nodes.clone();
    for mn in &ai_config.manual_nodes {
        if !combined_nodes.contains(mn) {
            combined_nodes.push(mn.clone());
        }
    }

    let valid_nodes: Vec<String> = combined_nodes
        .iter()
        .filter(|n| all_proxy_set.contains(n.as_str()) || *n == "DIRECT" || *n == "REJECT")
        .cloned()
        .collect();

    let (ai_group_proxies, ai_group_use): (Vec<Value>, Option<Vec<Value>>) = if !valid_nodes.is_empty() {
        // User has explicit qualified nodes: strictly ONLY use these nodes, no extra proxies, no provider use!
        (valid_nodes.into_iter().map(Value::from).collect(), None)
    } else if !all_proxy_names.is_empty() {
        // Initial state before any test: fallback to all proxies
        let mut list = all_proxy_names.clone();
        if !list.iter().any(|s| s == "DIRECT") {
            list.push("DIRECT".to_string());
        }
        let prov = if !all_provider_names.is_empty() {
            Some(all_provider_names.iter().cloned().map(Value::from).collect())
        } else {
            None
        };
        (list.into_iter().map(Value::from).collect(), prov)
    } else {
        let prov = if !all_provider_names.is_empty() {
            Some(all_provider_names.iter().cloned().map(Value::from).collect())
        } else {
            None
        };
        (vec![Value::from("DIRECT")], prov)
    };

    // 2. Ensure AI分组 and AI测试组 exist in proxy-groups
    let groups_val = config
        .entry(Value::from("proxy-groups"))
        .or_insert_with(|| Value::Sequence(Vec::new()));

    if let Value::Sequence(groups) = groups_val {
        let mut found_ai = false;
        let mut found_test = false;

        for group in groups.iter_mut() {
            if let Some(map) = group.as_mapping_mut() {
                let name = map.get("name").and_then(Value::as_str);
                if name == Some(AI_GROUP_NAME) {
                    found_ai = true;
                    map.insert(Value::from("proxies"), Value::Sequence(ai_group_proxies.clone()));
                    if let Some(ref use_seq) = ai_group_use {
                        map.insert(Value::from("use"), Value::Sequence(use_seq.clone()));
                    } else {
                        map.remove(&Value::from("use"));
                    }
                } else if name == Some(AI_TEST_GROUP_NAME) {
                    found_test = true;
                    let test_proxies: Vec<Value> = if !all_proxy_names.is_empty() {
                        all_proxy_names.iter().cloned().map(Value::from).collect()
                    } else {
                        vec![Value::from("DIRECT")]
                    };
                    map.insert(Value::from("proxies"), Value::Sequence(test_proxies));
                    map.insert(Value::from("hidden"), Value::from(true));
                    if !all_provider_names.is_empty() {
                        let prov_seq: Vec<Value> = all_provider_names.iter().cloned().map(Value::from).collect();
                        map.insert(Value::from("use"), Value::Sequence(prov_seq));
                    }
                }
            }
        }

        if !found_ai {
            let mut ai_group_map = Mapping::new();
            ai_group_map.insert(Value::from("name"), Value::from(AI_GROUP_NAME));
            ai_group_map.insert(Value::from("type"), Value::from("select"));
            ai_group_map.insert(Value::from("proxies"), Value::Sequence(ai_group_proxies));
            if let Some(use_seq) = ai_group_use {
                ai_group_map.insert(Value::from("use"), Value::Sequence(use_seq));
            }
            groups.push(Value::Mapping(ai_group_map));
            logging!(info, Type::Core, "成功注入 AI分组 到 proxy-groups");
        }

        if !found_test {
            let mut test_group_map = Mapping::new();
            test_group_map.insert(Value::from("name"), Value::from(AI_TEST_GROUP_NAME));
            test_group_map.insert(Value::from("type"), Value::from("select"));
            test_group_map.insert(Value::from("hidden"), Value::from(true));
            let test_proxies: Vec<Value> = if !all_proxy_names.is_empty() {
                all_proxy_names.iter().cloned().map(Value::from).collect()
            } else {
                vec![Value::from("DIRECT")]
            };
            test_group_map.insert(Value::from("proxies"), Value::Sequence(test_proxies));
            if !all_provider_names.is_empty() {
                let prov_seq: Vec<Value> = all_provider_names.iter().cloned().map(Value::from).collect();
                test_group_map.insert(Value::from("use"), Value::Sequence(prov_seq));
            }
            groups.push(Value::Mapping(test_group_map));
            logging!(info, Type::Core, "成功注入 AI测试组 到 proxy-groups");
        }
    }

    // 3. Ensure ai-test-mixed listener is configured for AI testing port
    let listeners_val = config
        .entry(Value::from("listeners"))
        .or_insert_with(|| Value::Sequence(Vec::new()));

    if let Value::Sequence(listeners) = listeners_val {
        let mut found_listener = false;
        for listener in listeners.iter() {
            if let Some(map) = listener.as_mapping() {
                if map.get("name").and_then(Value::as_str) == Some("ai-test-mixed") {
                    found_listener = true;
                    break;
                }
            }
        }
        if !found_listener {
            let mut listener_map = Mapping::new();
            listener_map.insert(Value::from("name"), Value::from("ai-test-mixed"));
            listener_map.insert(Value::from("type"), Value::from("mixed"));
            listener_map.insert(Value::from("port"), Value::from(AI_TEST_PORT));
            listener_map.insert(Value::from("listen"), Value::from("127.0.0.1"));
            listeners.push(Value::Mapping(listener_map));
            logging!(
                info,
                Type::Core,
                "成功注入 ai-test-mixed (端口 {}) 到 listeners",
                AI_TEST_PORT
            );
        }
    }

    // 4. Prepend AI rules to rules sequence
    let test_rule = format!("IN-PORT,{AI_TEST_PORT},{AI_TEST_GROUP_NAME}");

    let default_group = ai_config
        .site_groups
        .get("default")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(AI_GROUP_NAME);

    let get_group = |site_id: &str| -> &str {
        if let Some(target) = ai_config.site_groups.get(site_id) {
            let t = target.trim();
            if !t.is_empty() {
                return t;
            }
        }
        default_group
    };

    let is_site_enabled = |site_id: &str| -> bool {
        match &ai_config.selected_sites {
            Some(selected) => selected.iter().any(|s| s == site_id),
            None => true,
        }
    };

    let mut ai_rules = vec![test_rule];

    if is_site_enabled("chatgpt") {
        let g = get_group("chatgpt");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,openai.com,{g}"),
            format!("DOMAIN-SUFFIX,chatgpt.com,{g}"),
            format!("DOMAIN-SUFFIX,oaistatic.com,{g}"),
            format!("DOMAIN-SUFFIX,oaiusercontent.com,{g}"),
            format!("DOMAIN-KEYWORD,openai,{g}"),
            format!("DOMAIN-KEYWORD,chatgpt,{g}"),
            format!("GEOSITE,openai,{g}"),
        ]);
    }

    if is_site_enabled("claude") {
        let g = get_group("claude");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,anthropic.com,{g}"),
            format!("DOMAIN-SUFFIX,claude.ai,{g}"),
            format!("DOMAIN-KEYWORD,anthropic,{g}"),
            format!("DOMAIN-KEYWORD,claude,{g}"),
            format!("GEOSITE,anthropic,{g}"),
        ]);
    }

    if is_site_enabled("gemini") {
        let g = get_group("gemini");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,gemini.google.com,{g}"),
            format!("DOMAIN-SUFFIX,generativelanguage.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,bard.google.com,{g}"),
            format!("DOMAIN-SUFFIX,makersuite.google.com,{g}"),
            format!("DOMAIN-SUFFIX,aistudio.google.com,{g}"),
            format!("DOMAIN-SUFFIX,alkalimakersuite-pa.googleapis.com,{g}"),
            format!("DOMAIN-KEYWORD,alkalimakersuite,{g}"),
            format!("DOMAIN-SUFFIX,cloudaicompanion.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,aiplatform.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,firebaseml.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,proactivebackend-pa.googleapis.com,{g}"),
            format!("DOMAIN,ai.google.dev,{g}"),
            format!("DOMAIN-SUFFIX,deepmind.com,{g}"),
            format!("DOMAIN-SUFFIX,deepmind.google,{g}"),
            format!("DOMAIN-SUFFIX,generativeai.google,{g}"),
            format!("GEOSITE,google-gemini,{g}"),
            format!("GEOSITE,google-deepmind,{g}"),
        ]);
    }

    if is_site_enabled("antigravity") {
        let g = get_group("antigravity");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,daily-cloudcode-pa.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,cloudcode-pa.googleapis.com,{g}"),
            format!("DOMAIN-KEYWORD,cloudcode-pa,{g}"),
            format!("DOMAIN-SUFFIX,accounts.google.com,{g}"),
            format!("DOMAIN-SUFFIX,oauth2.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,apis.google.com,{g}"),
            format!("DOMAIN-SUFFIX,cloudresourcemanager.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,serviceusage.googleapis.com,{g}"),
            format!("DOMAIN-SUFFIX,googleusercontent.com,{g}"),
            format!("DOMAIN-SUFFIX,gstatic.com,{g}"),
        ]);
    }

    if is_site_enabled("telegram") {
        let g = get_group("telegram");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,telegram.org,{g}"),
            format!("DOMAIN-SUFFIX,t.me,{g}"),
            format!("DOMAIN-SUFFIX,telegram.me,{g}"),
            format!("GEOSITE,telegram,{g}"),
        ]);
    }

    if is_site_enabled("grok") {
        let g = get_group("grok");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,x.ai,{g}"),
            format!("DOMAIN-SUFFIX,grok.com,{g}"),
        ]);
    }

    if is_site_enabled("copilot") {
        let g = get_group("copilot");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,githubcopilot.com,{g}"),
            format!("DOMAIN-SUFFIX,copilot.microsoft.com,{g}"),
        ]);
    }

    if is_site_enabled("cursor") {
        let g = get_group("cursor");
        ai_rules.extend(vec![
            format!("DOMAIN-SUFFIX,cursor.com,{g}"),
            format!("DOMAIN-SUFFIX,cursor.sh,{g}"),
        ]);
    }

    if is_site_enabled("perplexity") {
        let g = get_group("perplexity");
        ai_rules.extend(vec![format!("DOMAIN-SUFFIX,perplexity.ai,{g}")]);
    }

    if is_site_enabled("deepseek") {
        let g = get_group("deepseek");
        ai_rules.extend(vec![format!("DOMAIN-SUFFIX,deepseek.com,{g}")]);
    }

    if is_site_enabled("midjourney") {
        let g = get_group("midjourney");
        ai_rules.extend(vec![format!("DOMAIN-SUFFIX,midjourney.com,{g}")]);
    }

    if is_site_enabled("poe") {
        let g = get_group("poe");
        ai_rules.extend(vec![format!("DOMAIN-SUFFIX,poe.com,{g}")]);
    }

    // IP for AI (ipforai.cc) & IP purity test / utility endpoints (always route to AI_GROUP_NAME)
    ai_rules.extend(vec![
        format!("DOMAIN-SUFFIX,ipforai.cc,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,ippure.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,123169.xyz,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,icanhazip.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,ipquery.io,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,ipapi.co,{AI_GROUP_NAME}"),
    ]);

    for custom in &ai_config.custom_rules {
        let clean = custom.trim();
        if !clean.is_empty() {
            let rule_str = if clean.contains(',') {
                clean.to_string()
            } else {
                let target_g = get_group(clean);
                format!("DOMAIN-SUFFIX,{clean},{target_g}")
            };
            if !ai_rules.contains(&rule_str) {
                ai_rules.push(rule_str);
            }
        }
    }

    let rules_val = config
        .entry(Value::from("rules"))
        .or_insert_with(|| Value::Sequence(Vec::new()));

    if let Value::Sequence(rules) = rules_val {
        let existing_rules: HashSet<String> = rules.iter().filter_map(Value::as_str).map(String::from).collect();

        let mut to_prepend = Vec::new();
        for rule in ai_rules {
            if !existing_rules.contains(&rule) {
                to_prepend.push(Value::from(rule));
            }
        }

        if !to_prepend.is_empty() {
            to_prepend.append(rules);
            *rules = to_prepend;
            logging!(debug, Type::Core, "已前置注入 AI 路由规则");
        }
    }

    config
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_enhance_ai_group() {
        let mut config = Mapping::new();
        config.insert(
            Value::from("proxies"),
            Value::Sequence(vec![Value::from("Node1"), Value::from("Node2")]),
        );
        config.insert(Value::from("rules"), Value::Sequence(vec![Value::from("MATCH,DIRECT")]));

        let enhanced = enhance_ai_group(config).await;

        // 1. Verify proxy-groups contains AI分组 and AI测试组
        let groups = enhanced
            .get(&Value::from("proxy-groups"))
            .unwrap()
            .as_sequence()
            .unwrap();
        let ai_group = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("AI分组"));
        assert!(ai_group.is_some());

        let ai_test_group = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("AI测试组"));
        assert!(ai_test_group.is_some());

        // 2. Verify listeners contains ai-test-mixed
        let listeners = enhanced.get(&Value::from("listeners")).unwrap().as_sequence().unwrap();
        assert!(
            listeners
                .iter()
                .any(|l| l.get("name").and_then(Value::as_str) == Some("ai-test-mixed"))
        );

        // 3. Verify rules has AI rules and IN-PORT rule prepended
        let rules = enhanced.get(&Value::from("rules")).unwrap().as_sequence().unwrap();
        assert!(rules.len() > 1);
        assert_eq!(rules.last().unwrap().as_str().unwrap(), "MATCH,DIRECT");
        assert!(rules.iter().any(|r| r.as_str() == Some("IN-PORT,7899,AI测试组")));
        assert!(
            rules
                .iter()
                .any(|r| r.as_str() == Some("DOMAIN-SUFFIX,ipforai.cc,AI分组"))
        );
        assert!(
            rules
                .iter()
                .any(|r| r.as_str() == Some("DOMAIN-SUFFIX,ippure.com,AI分组"))
        );
    }
}
