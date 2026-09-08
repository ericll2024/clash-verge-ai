export type SortRuleId = 'ippure' | 'delay' | 'name' | 'default'

export interface SortRuleItem {
  id: SortRuleId
  title: string
  subtitle: string
  icon: 'ippure' | 'delay' | 'name' | 'default'
}

export const ALL_SORT_RULES: Record<SortRuleId, SortRuleItem> = {
  ippure: {
    id: 'ippure',
    title: 'IP风险率',
    subtitle: '按IPPure风险率从低到高排列',
    icon: 'ippure',
  },
  delay: {
    id: 'delay',
    title: '节点延迟',
    subtitle: '按测速延迟从低到高排列',
    icon: 'delay',
  },
  name: {
    id: 'name',
    title: '节点名称',
    subtitle: '按节点名称字符顺序排列',
    icon: 'name',
  },
  default: {
    id: 'default',
    title: '订阅默认',
    subtitle: '保持订阅配置原始节点顺序',
    icon: 'default',
  },
}

export const DEFAULT_SORT_ORDER: SortRuleId[] = [
  'ippure',
  'delay',
  'name',
  'default',
]

const STORAGE_KEY_SORT_RULES = 'clash_verge_cascade_sort_rules'
const STORAGE_KEY_GROUP_SORT_RULES = 'clash_verge_group_cascade_sort_rules'

type Listener = () => void

class SortRulesService {
  private defaultSortRules: SortRuleId[] = [...DEFAULT_SORT_ORDER]
  private groupSortRules: Record<string, SortRuleId[]> = {}
  private listeners: Set<Listener> = new Set()

  constructor() {
    this.loadFromStorage()
  }

  private sanitizeRules(rules: unknown): SortRuleId[] {
    if (Array.isArray(rules) && rules.length > 0) {
      const validSet = new Set<SortRuleId>([
        'ippure',
        'delay',
        'name',
        'default',
      ])
      const filtered = rules.filter((id): id is SortRuleId =>
        validSet.has(id as SortRuleId),
      )
      DEFAULT_SORT_ORDER.forEach((rule) => {
        if (!filtered.includes(rule)) {
          filtered.push(rule)
        }
      })
      return filtered
    }
    return [...DEFAULT_SORT_ORDER]
  }

  private loadFromStorage() {
    if (typeof localStorage === 'undefined') return
    try {
      const savedDefault = localStorage.getItem(STORAGE_KEY_SORT_RULES)
      if (savedDefault) {
        this.defaultSortRules = this.sanitizeRules(JSON.parse(savedDefault))
      }
      const savedGroups = localStorage.getItem(STORAGE_KEY_GROUP_SORT_RULES)
      if (savedGroups) {
        const parsed = JSON.parse(savedGroups) as Record<string, unknown>
        if (parsed && typeof parsed === 'object') {
          for (const [group, rules] of Object.entries(parsed)) {
            this.groupSortRules[group] = this.sanitizeRules(rules)
          }
        }
      }
    } catch (e) {
      console.error('[SortRulesService] 加载存储失败:', e)
    }
  }

  private saveToStorage() {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(
        STORAGE_KEY_SORT_RULES,
        JSON.stringify(this.defaultSortRules),
      )
      localStorage.setItem(
        STORAGE_KEY_GROUP_SORT_RULES,
        JSON.stringify(this.groupSortRules),
      )
    } catch (e) {
      console.error('[SortRulesService] 保存存储失败:', e)
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public notify() {
    this.listeners.forEach((fn) => {
      try {
        fn()
      } catch (err) {
        console.error('[SortRulesService] 监听器通知失败:', err)
      }
    })
  }

  public getSortRules(groupName?: string): SortRuleId[] {
    if (groupName && this.groupSortRules[groupName]) {
      return [...this.groupSortRules[groupName]]
    }
    return [...this.defaultSortRules]
  }

  public setSortRules(
    groupNameOrRules: string | undefined | SortRuleId[],
    maybeRules?: SortRuleId[],
  ) {
    if (Array.isArray(groupNameOrRules)) {
      this.defaultSortRules = [...groupNameOrRules]
    } else if (typeof groupNameOrRules === 'string') {
      if (maybeRules) {
        this.groupSortRules[groupNameOrRules] = [...maybeRules]
      }
    } else if (maybeRules) {
      this.defaultSortRules = [...maybeRules]
    }
    this.saveToStorage()
    this.notify()
  }

  public resetSortRules(groupName?: string) {
    if (groupName) {
      delete this.groupSortRules[groupName]
    } else {
      this.defaultSortRules = [...DEFAULT_SORT_ORDER]
      this.groupSortRules = {}
    }
    this.saveToStorage()
    this.notify()
  }

  public moveRule(
    groupNameOrFromIndex: string | undefined | number,
    fromOrToIndex: number,
    maybeToIndex?: number,
  ) {
    const groupName =
      typeof groupNameOrFromIndex === 'string'
        ? groupNameOrFromIndex
        : undefined
    const fromIndex =
      typeof groupNameOrFromIndex === 'number'
        ? groupNameOrFromIndex
        : fromOrToIndex
    const toIndex =
      typeof groupNameOrFromIndex === 'number'
        ? fromOrToIndex
        : (maybeToIndex ?? fromOrToIndex)

    const current = this.getSortRules(groupName)
    if (
      fromIndex < 0 ||
      fromIndex >= current.length ||
      toIndex < 0 ||
      toIndex >= current.length ||
      fromIndex === toIndex
    ) {
      return
    }
    const updated = [...current]
    const [moved] = updated.splice(fromIndex, 1)
    updated.splice(toIndex, 0, moved)
    this.setSortRules(groupName, updated)
  }

  public applySort(): void {
    this.saveToStorage()
    this.notify()
  }
}

export const sortRulesService = new SortRulesService()
