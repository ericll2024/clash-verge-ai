import { aiGroupService } from '@/services/ai-group-service'
import delayManager from '@/services/delay'
import {
  type SortRuleId,
  sortRulesService,
} from '@/services/sort-rules-service'
import { memberDetails } from '@/types/proxy-view'
import { compareByDelay, DEFAULT_DELAY_TIMEOUT } from '@/utils/delay'
import { compileStringMatcher } from '@/utils/search-matcher'

import type { ResolvedMemberOccurrence } from './use-render-list'

export type ProxySortType = 0 | 1 | 2 | 3

export type ProxySearchState = {
  matchCase?: boolean
  matchWholeWord?: boolean
  useRegularExpression?: boolean
}

export function filterSort(
  proxies: ResolvedMemberOccurrence[],
  groupName: string,
  filterText: string,
  sortType: ProxySortType,
  latencyTimeout?: number,
  searchState?: ProxySearchState,
) {
  const fp = filterProxies(proxies, groupName, filterText, searchState)
  const sp = sortProxies(fp, groupName, sortType, latencyTimeout)
  return sp
}

const regex1 = /delay([=<>])(\d+|timeout|error)/i
const regex2 = /type=(.*)/i

export const isDelayFilter = (filterText: string) =>
  regex1.test(filterText.trim())

function filterProxies(
  proxies: ResolvedMemberOccurrence[],
  groupName: string,
  filterText: string,
  searchState?: ProxySearchState,
) {
  const query = filterText.trim()
  if (!query) return proxies

  const res1 = regex1.exec(query)
  if (res1) {
    const symbol = res1[1]
    const symbol2 = res1[2].toLowerCase()
    const value =
      symbol2 === 'error' ? 1e5 : symbol2 === 'timeout' ? 3000 : +symbol2

    return proxies.filter(({ member }) => {
      const delay = delayManager.getDelayFix(member, groupName)

      if (delay < 0) return false
      if (symbol === '=' && symbol2 === 'error') return delay >= 1e5
      if (symbol === '=' && symbol2 === 'timeout')
        return delay < 1e5 && delay >= 3000
      if (symbol === '=') return delay == value
      if (symbol === '<') return delay <= value
      if (symbol === '>') return delay >= value
      return false
    })
  }

  const res2 = regex2.exec(query)
  if (res2) {
    const type = res2[1].toLowerCase()
    return proxies.filter(({ member }) =>
      (memberDetails(member)?.type ?? '').toLowerCase().includes(type),
    )
  }

  const {
    matchCase = false,
    matchWholeWord = false,
    useRegularExpression = false,
  } = searchState ?? {}
  const compiled = compileStringMatcher(query, {
    matchCase,
    matchWholeWord,
    useRegularExpression,
  })

  if (!compiled.isValid) return []
  return proxies.filter(({ member }) => compiled.matcher(member.ref.name))
}

export function cascadeSortProxies(
  proxies: ResolvedMemberOccurrence[],
  groupName: string,
  sortRules: SortRuleId[],
  latencyTimeout?: number,
): ResolvedMemberOccurrence[] {
  if (!proxies || proxies.length <= 1) return proxies || []

  const effectiveTimeout =
    typeof latencyTimeout === 'number' && latencyTimeout > 0
      ? latencyTimeout
      : DEFAULT_DELAY_TIMEOUT

  const items = proxies.map((proxy, originalIndex) => {
    const name = proxy.member.ref.name
    const cached =
      aiGroupService.getCachedIpPure(name) ??
      aiGroupService.getCachedIpPure(name.trim())
    let fraudScore =
      cached?.fraudScore !== undefined && cached?.fraudScore !== null
        ? cached.fraudScore
        : null
    if (
      fraudScore === null &&
      cached?.pureScore !== undefined &&
      cached?.pureScore !== null
    ) {
      fraudScore = 100 - cached.pureScore
    }
    return {
      proxy,
      name,
      originalIndex,
      delay: delayManager.getDelayFix(proxy.member, groupName),
      fraudScore,
    }
  })

  items.sort((a, b) => {
    for (const rule of sortRules) {
      if (rule === 'ippure') {
        const hasA = a.fraudScore !== null
        const hasB = b.fraudScore !== null
        if (hasA && hasB) {
          if (a.fraudScore !== b.fraudScore) {
            return (a.fraudScore as number) - (b.fraudScore as number)
          }
        } else if (hasA && !hasB) {
          return -1
        } else if (!hasA && hasB) {
          return 1
        }
      } else if (rule === 'delay') {
        const cmp = compareByDelay(a.delay, b.delay, effectiveTimeout)
        if (cmp !== 0) return cmp
      } else if (rule === 'name') {
        const cmp = a.name.localeCompare(b.name)
        if (cmp !== 0) return cmp
      } else if (rule === 'default') {
        if (a.originalIndex !== b.originalIndex) {
          return a.originalIndex - b.originalIndex
        }
      }
    }
    return 0
  })

  return items.map((item) => item.proxy)
}

function sortProxies(
  proxies: ResolvedMemberOccurrence[],
  groupName: string,
  sortType: ProxySortType,
  latencyTimeout?: number,
) {
  if (!proxies || proxies.length <= 1) return proxies || []

  const effectiveTimeout =
    typeof latencyTimeout === 'number' && latencyTimeout > 0
      ? latencyTimeout
      : DEFAULT_DELAY_TIMEOUT

  if (sortType === 0) return proxies

  if (sortType === 1) {
    return proxies
      .map((proxy) => ({
        proxy,
        delay: delayManager.getDelayFix(proxy.member, groupName),
      }))
      .sort((a, b) => compareByDelay(a.delay, b.delay, effectiveTimeout))
      .map(({ proxy }) => proxy)
  }

  if (sortType === 2) {
    const list = proxies.slice()
    list.sort((a, b) => a.member.ref.name.localeCompare(b.member.ref.name))
    return list
  }

  return cascadeSortProxies(
    proxies,
    groupName,
    sortRulesService.getSortRules(groupName),
    latencyTimeout,
  )
}
