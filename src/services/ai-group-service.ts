import { invoke } from '@tauri-apps/api/core'
import { selectNodeForGroup } from 'tauri-plugin-mihomo-api'

import {
  type AIAutoRefreshConfig,
  DEFAULT_AI_GROUP,
  isRealProxyNode,
  loadAutoRefreshConfigFromStorage,
  loadCustomSitesFromStorage,
  loadDefaultGroupFromStorage,
  loadSelectedSitesFromStorage,
  loadSiteGroupsFromStorage,
  PRESET_AI_SITES,
  saveAutoRefreshConfigToStorage,
  saveDefaultGroupToStorage,
  saveSiteGroupsToStorage,
  testNodeLatency,
} from '@/components/proxy/ai-group/ai-sites-data'
import { enhanceProfiles, getProxyView } from '@/services/cmds'
import delayManager from '@/services/delay'
import { showNotice } from '@/services/notice-service'
import { revalidateQuery } from '@/services/query-client'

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
  levelLabel?: string
  ipTypeLabel?: string
  routeTypeLabel?: string
  riskLevelLabel?: string
  colo?: string
  deductions?: string[]
  source?: string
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
  manualNodes?: string[]
  ippureCache: Record<string, IpPureInfo>
  customRules?: string[]
  siteGroups?: Record<string, string>
  selectedSites?: string[]
}

const STORAGE_KEY_IPPURE = 'clash_verge_ippure_cache'
const STORAGE_KEY_AI_NODES = 'clash_verge_ai_nodes'
const STORAGE_KEY_NODE_DELAYS = 'clash_verge_ai_delays'
const STORAGE_KEY_MANUAL_NODES = 'clash_verge_ai_manual_nodes'

type Listener = () => void

class AiGroupService {
  private ippureCache: Map<string, IpPureInfo> = new Map()
  private aiNodes: Set<string> = new Set()
  private manualNodes: Set<string> = new Set()
  private siteGroups: Map<string, string> = new Map()
  private defaultGroup: string = DEFAULT_AI_GROUP
  private nodeDelayCache: Map<string, number> = new Map()
  private listeners: Set<Listener> = new Set()
  private testingNodes: Set<string> = new Set()
  private autoRefreshConfig: AIAutoRefreshConfig =
    loadAutoRefreshConfigFromStorage()
  private autoRefreshTimer: ReturnType<typeof setInterval> | null = null
  private isAutoRefreshing: boolean = false

  constructor() {
    this.loadFromStorage()
    // Sync with backend on startup
    void this.syncFromBackend()
    // Setup auto-refresh if enabled
    this.initAutoRefresh()
  }

  private initAutoRefresh() {
    this.autoRefreshConfig = loadAutoRefreshConfigFromStorage()
    if (this.autoRefreshConfig.enabled) {
      this.startAutoRefreshTimer()
    }
  }

  private startAutoRefreshTimer() {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer)
    }
    // Check every 30 seconds
    this.autoRefreshTimer = setInterval(() => {
      this.checkAutoRefreshTick()
    }, 30000)
  }

  private stopAutoRefreshTimer() {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer)
      this.autoRefreshTimer = null
    }
  }

  private checkAutoRefreshTick = () => {
    if (!this.autoRefreshConfig.enabled || this.isAutoRefreshing) return
    const intervalMs =
      Math.max(1, this.autoRefreshConfig.intervalMinutes) * 60 * 1000
    const lastRun = this.autoRefreshConfig.lastRunTime || 0
    const now = Date.now()
    if (now - lastRun >= intervalMs) {
      void this.runAutoRefresh(false)
    }
  }

  public getAutoRefreshConfig(): AIAutoRefreshConfig {
    return { ...this.autoRefreshConfig }
  }

  public isAutoRefreshRunning(): boolean {
    return this.isAutoRefreshing
  }

  public updateAutoRefreshConfig(newConfig: AIAutoRefreshConfig): void {
    this.autoRefreshConfig = { ...newConfig }
    saveAutoRefreshConfigToStorage(this.autoRefreshConfig)

    if (this.autoRefreshConfig.enabled) {
      this.startAutoRefreshTimer()
    } else {
      this.stopAutoRefreshTimer()
    }
    this.notify()
  }

  public async runAutoRefresh(manualTrigger = false): Promise<{
    success: boolean
    qualifiedCount: number
    selectedNode?: string
    preserved: boolean
  }> {
    if (this.isAutoRefreshing) {
      return { success: false, qualifiedCount: 0, preserved: false }
    }
    this.isAutoRefreshing = true
    this.notify()

    try {
      // 1. 获取全局代理状态及 AI 分组当前选中节点
      const proxyView = await getProxyView()
      const aiGroup = proxyView?.groups?.find((g) => g.name === 'AI分组')
      const previousNode = aiGroup?.now

      // 2. 收集所有可用真实代理节点
      const groupNames = new Set(proxyView?.groups?.map((g) => g.name) || [])
      groupNames.add('AI分组')
      groupNames.add('AI测试组')
      groupNames.add('GLOBAL')

      const records = Object.values(proxyView?.records || {})
      const candidateNames = records
        .filter((n) => isRealProxyNode(n.name, n.type, groupNames))
        .map((n) => n.name)
      const uniqueCandidates = Array.from(new Set(candidateNames))

      if (uniqueCandidates.length === 0) {
        if (manualTrigger) showNotice.error('定时刷新未找到可用的代理节点')
        return { success: false, qualifiedCount: 0, preserved: false }
      }

      // 3. 读取用户勾选的测试目标
      const customSites = loadCustomSitesFromStorage()
      const allAvailableSites = [...PRESET_AI_SITES, ...customSites]
      const selectedIds = loadSelectedSitesFromStorage(allAvailableSites)
      const targets = selectedIds.map((id) => {
        const item = allAvailableSites.find((s) => s.id === id)
        return item?.domain || item?.name || id
      })

      // 4. 批量测试节点（AI解锁 + 延迟测速 + IP纯净度）
      interface QualifiedItem {
        name: string
        delay: number
        pureScore: number
        fraudScore: number
      }
      const qualifiedItems: QualifiedItem[] = []

      for (const nodeName of uniqueCandidates) {
        try {
          const aiRes = await this.checkNodeAiUnlock(nodeName, targets)
          if (aiRes.qualified) {
            // 用户硬性要求：每次加入后，也要测试下延迟速度如何，如果是timeout就不要加入
            const delay = await testNodeLatency(nodeName)
            if (delay <= 0) {
              console.warn(
                `[AiGroupService] 节点 ${nodeName} 解锁通过但延迟超时(timeout)，剔除不予加入`,
              )
              continue
            }
            delayManager.setDelay(nodeName, 'AI分组', delay)
            delayManager.setDelay(nodeName, '', delay)
            this.setNodeDelay(nodeName, delay)

            let pureScore = 0
            let fraudScore = 100
            try {
              const ipRes = await this.checkNodeIpPure(nodeName)
              if (ipRes) {
                pureScore = ipRes.pureScore ?? 0
                fraudScore = ipRes.fraudScore ?? 100
              }
            } catch {}

            qualifiedItems.push({
              name: nodeName,
              delay,
              pureScore,
              fraudScore,
            })
          }
        } catch (e) {
          console.error(`[AiGroupService] 定时测试节点 ${nodeName} 失败:`, e)
        }
      }

      // 5. 覆盖更新并根据策略选定节点
      if (qualifiedItems.length > 0) {
        const strategy = this.autoRefreshConfig.strategy || 'keep_previous'
        let targetNode = qualifiedItems[0].name
        let preserved = false
        let noticeStrategyText = ''

        if (strategy === 'keep_previous') {
          // 选项1：保持上一次
          if (
            previousNode &&
            qualifiedItems.some((item) => item.name === previousNode)
          ) {
            targetNode = previousNode
            preserved = true
            noticeStrategyText = `保持当前节点：${targetNode}`
          } else {
            // 原节点失效或超时，回退到延迟最低节点
            const sortedByLatency = [...qualifiedItems].sort(
              (a, b) => a.delay - b.delay,
            )
            targetNode = sortedByLatency[0].name
            noticeStrategyText = `原节点不可用/超时，已切换至最快节点：${targetNode} (${sortedByLatency[0].delay}ms)`
          }
        } else if (strategy === 'ip_pure') {
          // 选项2：IP纯净优先（纯净度降序，并列按延迟升序）
          const sortedByPure = [...qualifiedItems].sort((a, b) => {
            if (b.pureScore !== a.pureScore) return b.pureScore - a.pureScore
            return a.delay - b.delay
          })
          targetNode = sortedByPure[0].name
          preserved = previousNode === targetNode
          noticeStrategyText = `IP纯净优先：${targetNode} (纯净度 ${sortedByPure[0].pureScore}%, 延迟 ${sortedByPure[0].delay}ms)`
        } else {
          // 选项3：延迟第一（延迟升序）
          const sortedByLatency = [...qualifiedItems].sort(
            (a, b) => a.delay - b.delay,
          )
          targetNode = sortedByLatency[0].name
          preserved = previousNode === targetNode
          noticeStrategyText = `延迟第一：${targetNode} (${sortedByLatency[0].delay}ms)`
        }

        const customDomains = customSites.map((s) => s.domain).filter(Boolean)
        const qualifiedNames = qualifiedItems.map((i) => i.name)
        // 保留手动添加的节点，防止被定时测试冲刷覆盖
        const finalNames = Array.from(
          new Set([...Array.from(this.manualNodes), ...qualifiedNames]),
        )
        await this.saveAiNodes(finalNames, customDomains)
        await enhanceProfiles()

        try {
          await selectNodeForGroup('AI分组', targetNode)
        } catch (selErr) {
          console.warn('[AiGroupService] 定时刷新自动选择节点失败:', selErr)
        }

        const delayMap: Record<string, number> = {}
        qualifiedItems.forEach((item) => {
          delayMap[item.name] = item.delay
        })
        this.saveNodeDelays(delayMap)
        delayManager.queueGroupNotification('AI分组')

        this.autoRefreshConfig.lastRunTime = Date.now()
        saveAutoRefreshConfigToStorage(this.autoRefreshConfig)
        await revalidateQuery(['getProxyView'])

        showNotice.success(
          `AI 节点定时刷新完成：已更新 ${qualifiedItems.length} 个非超时合格节点（${noticeStrategyText}）`,
        )

        return {
          success: true,
          qualifiedCount: qualifiedItems.length,
          selectedNode: targetNode,
          preserved,
        }
      } else {
        if (manualTrigger) {
          showNotice.info('定时刷新完成，未发现全部通过且网络正常的非超时节点')
        }
        return { success: false, qualifiedCount: 0, preserved: false }
      }
    } catch (err: any) {
      console.error('[AiGroupService] 定时刷新异常:', err)
      if (manualTrigger) {
        showNotice.error('AI 定时刷新失败', err)
      }
      return { success: false, qualifiedCount: 0, preserved: false }
    } finally {
      this.isAutoRefreshing = false
      this.notify()
    }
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
      const savedManual = localStorage.getItem(STORAGE_KEY_MANUAL_NODES)
      if (savedManual) {
        const parsed = JSON.parse(savedManual) as string[]
        parsed.forEach((n) => this.manualNodes.add(n))
      }
      const savedDelays = localStorage.getItem(STORAGE_KEY_NODE_DELAYS)
      if (savedDelays) {
        const parsed = JSON.parse(savedDelays) as Record<string, number>
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'number' && v > 0) {
            this.nodeDelayCache.set(k, v)
            delayManager.setDelay(k, 'AI分组', v)
            delayManager.setDelay(k, '', v)
          }
        })
      }
      const storedGroups = loadSiteGroupsFromStorage()
      this.siteGroups = new Map(Object.entries(storedGroups))
      this.defaultGroup = loadDefaultGroupFromStorage()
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
      localStorage.setItem(
        STORAGE_KEY_MANUAL_NODES,
        JSON.stringify(Array.from(this.manualNodes)),
      )
      const delaysObj: Record<string, number> = {}
      this.nodeDelayCache.forEach((v, k) => {
        delaysObj[k] = v
      })
      localStorage.setItem(STORAGE_KEY_NODE_DELAYS, JSON.stringify(delaysObj))
      const groupsObj = this.getAllSiteGroups()
      saveSiteGroupsToStorage(groupsObj)
      saveDefaultGroupToStorage(this.defaultGroup)
    } catch (e) {
      console.error('[AiGroupService] 保存缓存失败:', e)
    }
  }

  public saveNodeDelays(delays: Record<string, number>): void {
    Object.entries(delays).forEach(([k, v]) => {
      if (typeof v === 'number' && v > 0) {
        this.nodeDelayCache.set(k, v)
        delayManager.setDelay(k, 'AI分组', v)
        delayManager.setDelay(k, '', v)
      }
    })
    this.saveToStorage()
    delayManager.queueGroupNotification('AI分组')
    this.notify()
  }

  public setNodeDelay(nodeName: string, delay: number): void {
    if (delay > 0) {
      this.nodeDelayCache.set(nodeName, delay)
      delayManager.setDelay(nodeName, 'AI分组', delay)
      delayManager.setDelay(nodeName, '', delay)
      this.saveToStorage()
    }
  }

  public getCachedDelay(nodeName: string): number | undefined {
    return this.nodeDelayCache.get(nodeName)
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
        if (Array.isArray(state.manualNodes)) {
          this.manualNodes = new Set(state.manualNodes)
        }
        if (state.ippureCache) {
          Object.entries(state.ippureCache).forEach(([k, v]) => {
            this.ippureCache.set(k, v)
          })
        }
        if (state.siteGroups) {
          Object.entries(state.siteGroups).forEach(([k, v]) => {
            this.siteGroups.set(k, v)
          })
          if (state.siteGroups['default']) {
            this.defaultGroup = state.siteGroups['default']
          }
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

  public isInAiGroup(nodeName: string): boolean {
    return this.aiNodes.has(nodeName)
  }

  public isManualNode(nodeName: string): boolean {
    return this.manualNodes.has(nodeName)
  }

  public getManualNodes(): string[] {
    return Array.from(this.manualNodes)
  }

  public getAiNodes(): string[] {
    return Array.from(this.aiNodes)
  }

  public getSiteGroup(siteId: string): string | undefined {
    return this.siteGroups.get(siteId)
  }

  public getDefaultGroup(): string {
    return (
      this.siteGroups.get('default') || this.defaultGroup || DEFAULT_AI_GROUP
    )
  }

  public getAllSiteGroups(): Record<string, string> {
    const result: Record<string, string> = {}
    this.siteGroups.forEach((v, k) => {
      result[k] = v
    })
    if (!result['default']) {
      result['default'] = this.defaultGroup
    }
    return result
  }

  public async saveSiteSettings(
    siteGroups: Record<string, string>,
    selectedSites?: string[],
  ): Promise<void> {
    Object.entries(siteGroups).forEach(([k, v]) => {
      this.siteGroups.set(k, v)
    })
    if (siteGroups['default']) {
      this.defaultGroup = siteGroups['default']
      saveDefaultGroupToStorage(siteGroups['default'])
    }
    this.saveToStorage()
    this.notify()

    await invoke('save_ai_site_settings', {
      siteGroups: this.getAllSiteGroups(),
      selectedSites,
    })
  }

  public async saveAiNodes(
    nodes: string[],
    customRules?: string[],
    manualNodes?: string[],
  ): Promise<void> {
    this.aiNodes = new Set(nodes)
    if (manualNodes) {
      this.manualNodes = new Set(manualNodes)
    }
    this.saveToStorage()
    this.notify()
    await invoke('save_ai_group_nodes', {
      nodes,
      customRules,
      manualNodes: Array.from(this.manualNodes),
      siteGroups: this.getAllSiteGroups(),
    })
  }

  public async addManualNode(nodeName: string): Promise<void> {
    this.manualNodes.add(nodeName)
    this.aiNodes.add(nodeName)
    const customSites = loadCustomSitesFromStorage()
    const customDomains = customSites.map((s) => s.domain).filter(Boolean)
    await this.saveAiNodes(
      Array.from(this.aiNodes),
      customDomains,
      Array.from(this.manualNodes),
    )
    await enhanceProfiles()
    await revalidateQuery(['getProxyView'])
    showNotice.success(`已将节点 "${nodeName}" 直接加入 AI 分组`)
  }

  public async removeManualNode(nodeName: string): Promise<void> {
    this.manualNodes.delete(nodeName)
    this.aiNodes.delete(nodeName)
    const customSites = loadCustomSitesFromStorage()
    const customDomains = customSites.map((s) => s.domain).filter(Boolean)
    await this.saveAiNodes(
      Array.from(this.aiNodes),
      customDomains,
      Array.from(this.manualNodes),
    )
    await enhanceProfiles()
    await revalidateQuery(['getProxyView'])
    showNotice.success(`已将节点 "${nodeName}" 从 AI 分组移除`)
  }

  public async saveManualAiNodes(
    allSelectedNodes: string[],
    manualNodes: string[],
  ): Promise<void> {
    this.manualNodes = new Set(manualNodes)
    this.aiNodes = new Set(allSelectedNodes)
    const customSites = loadCustomSitesFromStorage()
    const customDomains = customSites.map((s) => s.domain).filter(Boolean)
    await this.saveAiNodes(allSelectedNodes, customDomains, manualNodes)
    await enhanceProfiles()
    await revalidateQuery(['getProxyView'])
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
   * 计算 IP for AI (ipforai.cc) 环境质量分与对应评级显示
   * pureScore (environmentScore) = 100 - fraudScore:
   * 85-100分: 优秀 (#166534)
   * 75-84分: 良好 (#22c55e)
   * 60-74分: 一般 (#84cc16)
   * 50-59分: 待检查 (#eab308)
   * 30-49分: 较高风险 (#f97316)
   * 0-29分: 高风险 (#dc2626)
   */
  public getRating(
    fraudScore?: number,
    customLevelLabel?: string,
  ): {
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

    const normalizedLabel =
      customLevelLabel === '待检查' ? '中等' : customLevelLabel

    const pureScore = Math.max(0, 100 - fraudScore)
    if (pureScore >= 85) {
      const label = normalizedLabel || '优秀'
      return {
        fraudScore,
        score: pureScore,
        label,
        text: `环境分 ${pureScore} · ${label}`,
        color: '#166534',
        bgColor: 'rgba(22, 101, 52, 0.12)',
      }
    }
    if (pureScore >= 75) {
      const label = normalizedLabel || '良好'
      return {
        fraudScore,
        score: pureScore,
        label,
        text: `环境分 ${pureScore} · ${label}`,
        color: '#22c55e',
        bgColor: 'rgba(34, 197, 94, 0.12)',
      }
    }
    if (pureScore >= 60) {
      const label = normalizedLabel || '一般'
      return {
        fraudScore,
        score: pureScore,
        label,
        text: `环境分 ${pureScore} · ${label}`,
        color: '#84cc16',
        bgColor: 'rgba(132, 204, 22, 0.12)',
      }
    }
    if (pureScore >= 50) {
      const label = normalizedLabel || '中等'
      return {
        fraudScore,
        score: pureScore,
        label,
        text: `环境分 ${pureScore} · ${label}`,
        color: '#eab308',
        bgColor: 'rgba(234, 179, 8, 0.12)',
      }
    }
    if (pureScore >= 30) {
      const label = normalizedLabel || '较高风险'
      return {
        fraudScore,
        score: pureScore,
        label,
        text: `环境分 ${pureScore} · ${label}`,
        color: '#f97316',
        bgColor: 'rgba(249, 115, 22, 0.12)',
      }
    }
    const label = normalizedLabel || '高风险'
    return {
      fraudScore,
      score: pureScore,
      label,
      text: `环境分 ${pureScore} · ${label}`,
      color: '#dc2626',
      bgColor: 'rgba(220, 38, 38, 0.12)',
    }
  }
}

export const aiGroupService = new AiGroupService()
