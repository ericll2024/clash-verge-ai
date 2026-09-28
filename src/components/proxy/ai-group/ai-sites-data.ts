import { delayProxyByName } from 'tauri-plugin-mihomo-api'

export interface AISiteOption {
  id: string
  name: string
  domain: string
  desc: string
  isCustom?: boolean
  group?: string
}

export const PRESET_AI_SITES: AISiteOption[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT / OpenAI',
    domain: 'chatgpt.com',
    desc: 'OpenAI 官方对话与 API',
  },
  {
    id: 'claude',
    name: 'Claude (Anthropic)',
    domain: 'claude.ai',
    desc: 'Anthropic 旗下 Claude 模型',
  },
  {
    id: 'gemini',
    name: 'Gemini (Google)',
    domain: 'gemini.google.com',
    desc: 'Google 大模型与开发接口',
  },
  {
    id: 'antigravity',
    name: 'Antigravity / Cloud Code',
    domain: 'daily-cloudcode-pa.googleapis.com',
    desc: 'Google Deepmind 智能编程助手与后端',
  },
  {
    id: 'telegram',
    name: 'Telegram (TG)',
    domain: 'telegram.org',
    desc: 'Telegram 官方通讯服务',
  },
  {
    id: 'grok',
    name: 'Grok (xAI)',
    domain: 'x.ai',
    desc: 'xAI 旗下 Grok 智能助手',
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    domain: 'copilot.github.com',
    desc: 'GitHub / Microsoft 编程辅助',
  },
  {
    id: 'cursor',
    name: 'Cursor IDE',
    domain: 'cursor.com',
    desc: 'Cursor AI 代码编辑器服务',
  },
  {
    id: 'perplexity',
    name: 'Perplexity AI',
    domain: 'perplexity.ai',
    desc: '新一代智能搜索与解答',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    domain: 'deepseek.com',
    desc: 'DeepSeek 深度求索',
  },
  {
    id: 'midjourney',
    name: 'Midjourney',
    domain: 'midjourney.com',
    desc: 'AI 图像生成与创作平台',
  },
  {
    id: 'poe',
    name: 'Poe (Quora)',
    domain: 'poe.com',
    desc: '多模型集成对话平台',
  },
]

export const DEFAULT_SELECTED_SITES = [
  'chatgpt',
  'claude',
  'gemini',
  'antigravity',
  'telegram',
]

const STORAGE_KEY_CUSTOM_SITES = 'clash_verge_custom_ai_sites'
const STORAGE_KEY_SELECTED_SITES = 'clash_verge_ai_test_sites'

export const loadCustomSitesFromStorage = (): AISiteOption[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_SITES)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {}
  return []
}

export const saveCustomSitesToStorage = (sites: AISiteOption[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY_CUSTOM_SITES, JSON.stringify(sites))
  } catch {}
}

export const loadSelectedSitesFromStorage = (
  allAvailableSites: AISiteOption[],
): string[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SELECTED_SITES)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const validIds = new Set(allAvailableSites.map((s) => s.id))
        const filtered = parsed.filter((id: string) => validIds.has(id))
        if (filtered.length > 0) return Array.from(new Set(filtered))
      }
    }
  } catch {}
  return DEFAULT_SELECTED_SITES.filter((id) =>
    allAvailableSites.some((s) => s.id === id),
  )
}

export const saveSelectedSitesToStorage = (ids: string[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY_SELECTED_SITES, JSON.stringify(ids))
  } catch {}
}

export const STORAGE_KEY_SITE_GROUPS = 'clash_verge_ai_site_groups'
export const STORAGE_KEY_DEFAULT_GROUP = 'clash_verge_ai_default_group'
export const DEFAULT_AI_GROUP = 'AI分组'

export const loadSiteGroupsFromStorage = (): Record<string, string> => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SITE_GROUPS)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        return parsed
      }
    }
  } catch {}
  return {}
}

export const saveSiteGroupsToStorage = (
  groups: Record<string, string>,
): void => {
  try {
    localStorage.setItem(STORAGE_KEY_SITE_GROUPS, JSON.stringify(groups))
  } catch {}
}

export const loadDefaultGroupFromStorage = (): string => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DEFAULT_GROUP)
    if (raw && typeof raw === 'string') return raw
  } catch {}
  return DEFAULT_AI_GROUP
}

export const saveDefaultGroupToStorage = (group: string): void => {
  try {
    localStorage.setItem(STORAGE_KEY_DEFAULT_GROUP, group)
  } catch {}
}

export type AIRefreshStrategy = 'keep_previous' | 'ip_pure' | 'lowest_latency'

export interface AIAutoRefreshConfig {
  enabled: boolean
  intervalMinutes: number
  strategy: AIRefreshStrategy
  preserveCurrentNode?: boolean // 兼容旧字段
  lastRunTime?: number
}

export const DEFAULT_AUTO_REFRESH_CONFIG: AIAutoRefreshConfig = {
  enabled: false,
  intervalMinutes: 60,
  strategy: 'keep_previous',
}

const STORAGE_KEY_AUTO_REFRESH = 'clash_verge_ai_auto_refresh'

export const loadAutoRefreshConfigFromStorage = (): AIAutoRefreshConfig => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AUTO_REFRESH)
    if (raw) {
      const parsed = JSON.parse(raw)
      const strategy: AIRefreshStrategy =
        parsed.strategy === 'ip_pure' || parsed.strategy === 'lowest_latency'
          ? parsed.strategy
          : 'keep_previous'

      return {
        ...DEFAULT_AUTO_REFRESH_CONFIG,
        ...parsed,
        strategy,
        intervalMinutes: Math.max(1, Number(parsed.intervalMinutes) || 60),
      }
    }
  } catch {}
  return DEFAULT_AUTO_REFRESH_CONFIG
}

export const saveAutoRefreshConfigToStorage = (
  config: AIAutoRefreshConfig,
): void => {
  try {
    localStorage.setItem(STORAGE_KEY_AUTO_REFRESH, JSON.stringify(config))
  } catch {}
}

/**
 * 测试指定代理节点的延迟 (ms)
 * 若返回 <= 0 表示超时 (Timeout) 或测速失败
 */
export const testNodeLatency = async (
  proxyName: string,
  testUrl = 'https://www.gstatic.com/generate_204',
  timeout = 5000,
): Promise<number> => {
  try {
    const res = await delayProxyByName(proxyName, testUrl, timeout)
    if (res && typeof res.delay === 'number' && res.delay > 0) {
      return res.delay
    }
    return 0
  } catch {
    return 0
  }
}

// 严格过滤非真实代理节点的伪节点、公告、规则以及策略组
export const INVALID_NODE_TYPES = new Set([
  'compatible',
  'direct',
  'reject',
  'pass',
  'dns',
  'unknown',
])

export const NOTICE_KEYWORDS = [
  '更新订阅',
  '激活订阅',
  '官网',
  '托管',
  '转换',
  '剩余流量',
  '到期',
  '重置',
  '群',
  'tg',
  'telegram',
  '公告',
  '通知',
  '提示',
  '套餐',
  '续费',
  '流量',
  '客服',
  '说明',
  '规则',
  'expire',
  'traffic',
  'reset',
  'notice',
  'announcement',
  'compatible',
  'http://',
  'https://',
  'www.',
]

export const isRealProxyNode = (
  name: string,
  type?: string,
  groupNames?: Set<string>,
): boolean => {
  if (!name || typeof name !== 'string') return false
  const trimmed = name.trim()
  if (!trimmed) return false

  // 1. 排除系统保留与基础组
  const upper = trimmed.toUpperCase()
  if (
    upper === 'DIRECT' ||
    upper === 'REJECT' ||
    upper === 'GLOBAL' ||
    upper === 'AI分组' ||
    upper === 'AI测试组' ||
    upper === 'COMPATIBLE'
  ) {
    return false
  }

  // 2. 排除策略组名称（避免把策略组当作代理节点）
  if (groupNames && groupNames.has(trimmed)) {
    return false
  }

  // 3. 排除非代理类型（如 Compatible, Direct, Reject 等）
  if (type) {
    const lowerType = type.trim().toLowerCase()
    if (INVALID_NODE_TYPES.has(lowerType)) {
      return false
    }
  }

  // 4. 排除机场公告、订阅说明等伪节点
  const lowerName = trimmed.toLowerCase()
  for (const kw of NOTICE_KEYWORDS) {
    if (lowerName.includes(kw)) {
      return false
    }
  }

  return true
}

export const COUNTRY_MAP: Record<string, string> = {
  HK: '香港',
  TW: '台湾',
  MO: '澳门',
  JP: '日本',
  US: '美国',
  SG: '新加坡',
  KR: '韩国',
  GB: '英国',
  UK: '英国',
  DE: '德国',
  FR: '法国',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  IN: '印度',
  MY: '马来西亚',
  TH: '泰国',
  VN: '越南',
  PH: '菲律宾',
  ID: '印尼',
  BR: '巴西',
  AR: '阿根廷',
  TR: '土耳其',
  NL: '荷兰',
  IT: '意大利',
  ES: '西班牙',
  CH: '瑞士',
  SE: '瑞典',
  NO: '挪威',
  FI: '芬兰',
  IE: '爱尔兰',
  NZ: '新西兰',
  ZA: '南非',
  AE: '阿联酋',
}

export const getCountryFlag = (countryCode?: string) => {
  if (!countryCode || countryCode.length !== 2) return ''
  const codePoints = countryCode
    .toUpperCase()
    .split('')
    .map((char) => 127397 + char.charCodeAt(0))
  return String.fromCodePoint(...codePoints)
}

export const formatCountryName = (
  countryCode?: string,
  countryName?: string,
) => {
  if (countryCode) {
    const code = countryCode.toUpperCase()
    if (COUNTRY_MAP[code]) return COUNTRY_MAP[code]
    try {
      const dn = new Intl.DisplayNames(['zh-CN'], { type: 'region' })
      const res = dn.of(code)
      if (res) return res.replace(/特别行政区|地区/g, '')
    } catch {}
  }
  if (countryName) {
    const lower = countryName.toLowerCase()
    if (lower.includes('hong kong')) return '香港'
    if (lower.includes('taiwan')) return '台湾'
    if (lower.includes('japan')) return '日本'
    if (lower.includes('united states') || lower === 'usa' || lower === 'us')
      return '美国'
    if (lower.includes('singapore')) return '新加坡'
    if (lower.includes('korea')) return '韩国'
    if (lower.includes('germany')) return '德国'
    if (lower.includes('united kingdom') || lower === 'uk' || lower === 'gb')
      return '英国'
    if (lower.includes('france')) return '法国'
    if (lower.includes('canada')) return '加拿大'
    if (lower.includes('australia')) return '澳大利亚'
    if (lower.includes('russia')) return '俄罗斯'
    if (lower.includes('india')) return '印度'
    if (lower.includes('brazil')) return '巴西'
    if (lower.includes('argentina')) return '阿根廷'
    if (lower.includes('turkey') || lower.includes('türkiye')) return '土耳其'
    if (lower.includes('netherlands')) return '荷兰'
    return countryName
  }
  return ''
}

export const formatCountryDisplay = (
  countryCode?: string,
  countryName?: string,
) => {
  const name = formatCountryName(countryCode, countryName)
  const flag = getCountryFlag(countryCode)
  if (name && flag) return `${flag} ${name}`
  return name || flag || ''
}
