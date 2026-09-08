use anyhow::Result;
use clash_verge_logging::{Type, logging};
use serde::{Deserialize, Serialize};
use serde_yaml_ng::{Mapping, Value};
use std::collections::{HashMap, HashSet};
use tokio::fs;

use crate::utils::dirs;

pub const AI_GROUP_NAME: &str = "AI分组";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiGroupConfig {
    pub enabled: bool,
    pub nodes: Vec<String>,
    pub ippure_cache: HashMap<String, IpPureInfo>,
    #[serde(default)]
    pub custom_rules: Vec<String>,
}

impl Default for AiGroupConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            nodes: Vec::new(),
            ippure_cache: HashMap::new(),
            custom_rules: Vec::new(),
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

    // Determine members of AI分组:
    // Put qualified AI nodes first, then append other proxies so select_node_for_group never fails on candidate nodes during testing.
    let mut group_proxies: Vec<String> = if !ai_config.nodes.is_empty() {
        let mut list = ai_config.nodes.clone();
        for p in &all_proxy_names {
            if !list.contains(p) {
                list.push(p.clone());
            }
        }
        list
    } else if !all_proxy_names.is_empty() {
        all_proxy_names.clone()
    } else {
        Vec::new()
    };

    if !group_proxies.iter().any(|s| s == "DIRECT") {
        group_proxies.push("DIRECT".to_string());
    }

    // 2. Ensure AI分组 exists in proxy-groups
    let proxy_val_seq: Vec<Value> = group_proxies.into_iter().map(Value::from).collect();
    let provider_val_seq: Vec<Value> = all_provider_names.into_iter().map(Value::from).collect();

    let groups_val = config
        .entry(Value::from("proxy-groups"))
        .or_insert_with(|| Value::Sequence(Vec::new()));

    if let Value::Sequence(groups) = groups_val {
        let mut found = false;
        for group in groups.iter_mut() {
            if let Some(map) = group.as_mapping_mut() {
                if map.get("name").and_then(Value::as_str) == Some(AI_GROUP_NAME) {
                    found = true;
                    map.insert(Value::from("proxies"), Value::Sequence(proxy_val_seq.clone()));
                    if !provider_val_seq.is_empty() {
                        map.insert(Value::from("use"), Value::Sequence(provider_val_seq.clone()));
                    }
                    break;
                }
            }
        }

        if !found {
            let mut ai_group_map = Mapping::new();
            ai_group_map.insert(Value::from("name"), Value::from(AI_GROUP_NAME));
            ai_group_map.insert(Value::from("type"), Value::from("select"));
            ai_group_map.insert(Value::from("proxies"), Value::Sequence(proxy_val_seq));
            if !provider_val_seq.is_empty() {
                ai_group_map.insert(Value::from("use"), Value::Sequence(provider_val_seq));
            }
            groups.push(Value::Mapping(ai_group_map));
            logging!(info, Type::Core, "成功注入 AI分组 到 proxy-groups");
        }
    }

    // 3. Prepend AI rules to rules sequence
    let ai_rules = vec![
        format!("DOMAIN-SUFFIX,openai.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,chatgpt.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,oaistatic.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,oaiusercontent.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-KEYWORD,openai,{AI_GROUP_NAME}"),
        format!("DOMAIN-KEYWORD,chatgpt,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,anthropic.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,claude.ai,{AI_GROUP_NAME}"),
        format!("DOMAIN-KEYWORD,anthropic,{AI_GROUP_NAME}"),
        format!("DOMAIN-KEYWORD,claude,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,gemini.google.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,generativelanguage.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,bard.google.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,makersuite.google.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,daily-cloudcode-pa.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,cloudcode-pa.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-KEYWORD,cloudcode-pa,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,aistudio.google.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,alkalimakersuite-pa.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-KEYWORD,alkalimakersuite,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,cloudaicompanion.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,aiplatform.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,firebaseml.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,proactivebackend-pa.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN,ai.google.dev,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,deepmind.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,deepmind.google,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,generativeai.google,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,accounts.google.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,oauth2.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,apis.google.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,cloudresourcemanager.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,serviceusage.googleapis.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,googleusercontent.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,gstatic.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,telegram.org,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,t.me,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,telegram.me,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,x.ai,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,grok.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,githubcopilot.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,copilot.microsoft.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,cursor.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,cursor.sh,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,perplexity.ai,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,deepseek.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,midjourney.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,poe.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,ippure.com,{AI_GROUP_NAME}"),
        format!("DOMAIN-SUFFIX,ipquery.io,{AI_GROUP_NAME}"),
        format!("GEOSITE,openai,{AI_GROUP_NAME}"),
        format!("GEOSITE,anthropic,{AI_GROUP_NAME}"),
        format!("GEOSITE,google-gemini,{AI_GROUP_NAME}"),
        format!("GEOSITE,google-deepmind,{AI_GROUP_NAME}"),
        format!("GEOSITE,telegram,{AI_GROUP_NAME}"),
    ];

    let mut ai_rules = ai_rules;
    for custom in &ai_config.custom_rules {
        let clean = custom.trim();
        if !clean.is_empty() {
            let rule_str = if clean.contains(',') {
                clean.to_string()
            } else {
                format!("DOMAIN-SUFFIX,{clean},{AI_GROUP_NAME}")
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

        // 1. Verify proxy-groups contains AI分组
        let groups = enhanced
            .get(&Value::from("proxy-groups"))
            .unwrap()
            .as_sequence()
            .unwrap();
        let ai_group = groups
            .iter()
            .find(|g| g.get("name").and_then(Value::as_str) == Some("AI分组"));
        assert!(ai_group.is_some());

        // 2. Verify rules has AI rules prepended
        let rules = enhanced.get(&Value::from("rules")).unwrap().as_sequence().unwrap();
        assert!(rules.len() > 1);
        assert_eq!(rules.last().unwrap().as_str().unwrap(), "MATCH,DIRECT");
        assert!(
            rules
                .iter()
                .any(|r| r.as_str() == Some("DOMAIN-SUFFIX,openai.com,AI分组"))
        );
        assert!(
            rules
                .iter()
                .any(|r| r.as_str() == Some("DOMAIN-SUFFIX,gemini.google.com,AI分组"))
        );
        assert!(
            rules
                .iter()
                .any(|r| r.as_str() == Some("DOMAIN-SUFFIX,ippure.com,AI分组"))
        );
    }
}
