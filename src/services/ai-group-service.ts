import { invoke } from '@tauri-apps/api/core'

export interface IpPureInfo {
  ip?: string
  asn?: number
  asOrganization?: string
  country?: string
  countryCode?: string
  region?: string
  city?: string
  fraudScore?: number
  isResidential?: boolean
  pureScore?: number
  checkTime?: string
  status?: string
}

export interface AiSiteUnlockItem {
  name: string
  ok: boolean
  status: string
  region?: string | null
}

export interface AiUnlockResult {
  nodeName: string
  items?: AiSiteUnlockItem[]
  totalTested?: number
  totalPassed?: number
  statusText?: '全部通过' | '部分通过' | '全部不通过' | string
  qualified: boolean
  gptOk?: boolean
  gptStatus?: string
  gptRegion?: string | null
  geminiOk?: boolean
  geminiStatus?: string
  geminiRegion?: string | null
}

export interface AiGroupConfig {
  enabled: boolean
  nodes: string[]
  ippureCache: Record<string, IpPureInfo>
}

const STORAGE_KEY_IPPURE = 'clash_verge_ippure_cache'
const STORAGE_KEY_AI_NODES = 'clash_verge_ai_nodes'

type Listener = () => void

class AiGroupService {
  private ippureCache: Map<string, IpPureInfo> = new Map()
  private aiNodes: Set<string> = new Set()
  private listeners: Set<Listener> = new Set()
  private testingNodes: Set<string> = new Set()

  constructor() {
    this.loadFromStorage()
    // Sync with backend on startup
    void this.syncFromBackend()
  }

  private loadFromStorage() {
    if (typeof localStorage === 'undefined') return
    try {
      const savedIpPure = localStorage.getItem(STORAGE_KEY_IPPURE)
      if (savedIpPure) {
        const parsed = JSON.parse(savedIpPure) as Record<string, IpPureInfo>
        Object.entries(parsed).forEach(([k, v]) => this.ippureCache.set(k, v))
      }
      const savedNodes = localStorage.getItem(STORAGE_KEY_AI_NODES)
      if (savedNodes) {
        const parsed = JSON.parse(savedNodes) as string[]
        parsed.forEach((n) => this.aiNodes.add(n))
      }
    } catch (e) {
      console.error('[AiGroupService] 无法从 localStorage 加载缓存:', e)
    }
  }

  private saveToStorage() {
    if (typeof localStorage === 'undefined') return
    try {
      const obj: Record<string, IpPureInfo> = {}
      this.ippureCache.forEach((v, k) => {
        obj[k] = v
      })
      localStorage.setItem(STORAGE_KEY_IPPURE, JSON.stringify(obj))
      localStorage.setItem(
        STORAGE_KEY_AI_NODES,
        JSON.stringify(Array.from(this.aiNodes)),
      )
    } catch (e) {
      console.error('[AiGroupService] 保存缓存失败:', e)
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn()
      } catch (err) {
        console.error('[AiGroupService] 监听器通知失败:', err)
      }
    })
  }

  public async syncFromBackend(): Promise<AiGroupConfig | null> {
    try {
      if (typeof window === 'undefined') return null
      const state = await invoke<AiGroupConfig>('get_ai_group_state')
      if (state) {
        if (Array.isArray(state.nodes) && state.nodes.length > 0) {
          this.aiNodes = new Set(state.nodes)
        }
        if (state.ippureCache) {
          Object.entries(state.ippureCache).forEach(([k, v]) => {
            this.ippureCache.set(k, v)
          })
        }
        this.saveToStorage()
        this.notify()
      }
      return state
    } catch (err) {
      console.warn('[AiGroupService] 获取 AI 分组后端状态失败:', err)
      return null
    }
  }

  public getCachedIpPure(nodeName: string): IpPureInfo | undefined {
    return this.ippureCache.get(nodeName)
  }

  public isNodeTesting(nodeName: string): boolean {
    return this.testingNodes.has(nodeName)
  }

  public isAiNode(nodeName: string): boolean {
    return this.aiNodes.has(nodeName)
  }

  public getAiNodes(): string[] {
    return Array.from(this.aiNodes)
  }

  public async saveAiNodes(
    nodes: string[],
    customRules?: string[],
  ): Promise<void> {
    this.aiNodes = new Set(nodes)
    this.saveToStorage()
    this.notify()
    await invoke('save_ai_group_nodes', { nodes, customRules })
  }

  public async checkNodeAiUnlock(
    nodeName: string,
    targets?: string[],
  ): Promise<AiUnlockResult> {
    this.testingNodes.add(nodeName)
    this.notify()
    try {
      const res = await invoke<AiUnlockResult>('check_node_ai_unlock', {
        nodeName,
        targets,
      })
      return res
    } finally {
      this.testingNodes.delete(nodeName)
      this.notify()
    }
  }

  public async checkNodeIpPure(nodeName: string): Promise<IpPureInfo> {
    this.testingNodes.add(nodeName)
    this.notify()
    try {
      const res = await invoke<IpPureInfo>('check_node_ippure', { nodeName })
      if (res) {
        this.ippureCache.set(nodeName, res)
        this.saveToStorage()
      }
      return res
    } finally {
      this.testingNodes.delete(nodeName)
      this.notify()
    }
  }

  /**
   * 计算 IPPure 风险评级与对应显示（与 ippure.com 网站一致）
   * 0-15%: 极度纯净 (#166534)
   * 15-25%: 纯净 (#22c55e)
   * 25-40%: 中性 (#84cc16)
   * 40-50%: 轻度风险 (#eab308)
   * 50-70%: 中度风险 (#f97316)
   * 70-100%: 极度风险 (#dc2626)
   */
  public getRating(fraudScore?: number): {
    fraudScore: number
    score: number
    label: string
    text: string
    color: string
    bgColor: string
  } {
    if (fraudScore === undefined || fraudScore === null || fraudScore < 0) {
      return {
        fraudScore: -1,
        score: -1,
        label: '未知',
        text: '未知',
        color: '#9e9e9e',
        bgColor: 'rgba(158, 158, 158, 0.12)',
      }
    }

    const pureScore = Math.max(0, 100 - fraudScore)
    if (fraudScore <= 15) {
      return {
        fraudScore,
        score: pureScore,
        label: '极度纯净',
        text: `${fraudScore}% 极度纯净`,
        color: '#166534',
        bgColor: 'rgba(22, 101, 52, 0.12)',
      }
    }
    if (fraudScore <= 25) {
      return {
        fraudScore,
        score: pureScore,
        label: '纯净',
        text: `${fraudScore}% 纯净`,
        color: '#22c55e',
        bgColor: 'rgba(34, 197, 94, 0.12)',
      }
    }
    if (fraudScore <= 40) {
      return {
        fraudScore,
        score: pureScore,
        label: '中性',
        text: `${fraudScore}% 中性`,
        color: '#84cc16',
        bgColor: 'rgba(132, 204, 22, 0.12)',
      }
    }
    if (fraudScore <= 50) {
      return {
        fraudScore,
        score: pureScore,
        label: '轻度风险',
        text: `${fraudScore}% 轻度风险`,
        color: '#eab308',
        bgColor: 'rgba(234, 179, 8, 0.12)',
      }
    }
    if (fraudScore <= 70) {
      return {
        fraudScore,
        score: pureScore,
        label: '中度风险',
        text: `${fraudScore}% 中度风险`,
        color: '#f97316',
        bgColor: 'rgba(249, 115, 22, 0.12)',
      }
    }
    return {
      fraudScore,
      score: pureScore,
      label: '极度风险',
      text: `${fraudScore}% 极度风险`,
      color: '#dc2626',
      bgColor: 'rgba(220, 38, 38, 0.12)',
    }
  }
}

export const aiGroupService = new AiGroupService()
