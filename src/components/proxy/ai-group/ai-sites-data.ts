export interface AISiteOption {
  id: string
  name: string
  domain: string
  desc: string
  isCustom?: boolean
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
