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

type Listener = () => void

class SortRulesService {
  private sortRules: SortRuleId[] = [...DEFAULT_SORT_ORDER]
  private listeners: Set<Listener> = new Set()

  constructor() {
    this.loadFromStorage()
  }

  private loadFromStorage() {
    if (typeof localStorage === 'undefined') return
    try {
      const savedRules = localStorage.getItem(STORAGE_KEY_SORT_RULES)
      if (savedRules) {
        const parsed = JSON.parse(savedRules) as string[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          const validSet = new Set<SortRuleId>([
            'ippure',
            'delay',
            'name',
            'default',
          ])
          const filtered = parsed.filter((id): id is SortRuleId =>
            validSet.has(id as SortRuleId),
          )
          // Ensure all 4 rules are present
          DEFAULT_SORT_ORDER.forEach((rule) => {
            if (!filtered.includes(rule)) {
              filtered.push(rule)
            }
          })
          this.sortRules = filtered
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
        JSON.stringify(this.sortRules),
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

  public getSortRules(): SortRuleId[] {
    return [...this.sortRules]
  }

  public setSortRules(rules: SortRuleId[]) {
    this.sortRules = [...rules]
    this.saveToStorage()
    this.notify()
  }

  public resetSortRules() {
    this.setSortRules(DEFAULT_SORT_ORDER)
  }

  public moveRule(fromIndex: number, toIndex: number) {
    if (
      fromIndex < 0 ||
      fromIndex >= this.sortRules.length ||
      toIndex < 0 ||
      toIndex >= this.sortRules.length ||
      fromIndex === toIndex
    ) {
      return
    }
    const updated = [...this.sortRules]
    const [moved] = updated.splice(fromIndex, 1)
    updated.splice(toIndex, 0, moved)
    this.setSortRules(updated)
  }

  public applySort(): void {
    this.saveToStorage()
    this.notify()
  }
}

export const sortRulesService = new SortRulesService()
