import {
  AutoAwesomeRounded,
  CheckCircleRounded,
  CloseRounded,
  LanguageRounded,
  OpenInFullRounded,
  PictureInPictureAltRounded,
  PlaylistAddCheckRounded,
  PlayArrowRounded,
  SecurityRounded,
  StopRounded,
  TuneRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { useCallback, useMemo, useRef, useState } from 'react'
import { selectNodeForGroup } from 'tauri-plugin-mihomo-api'

import { useProxiesData } from '@/providers/app-data-context'
import {
  aiGroupService,
  type AiUnlockResult,
  type IpPureInfo,
} from '@/services/ai-group-service'
import { enhanceProfiles } from '@/services/cmds'
import delayManager from '@/services/delay'
import { showNotice } from '@/services/notice-service'
import { revalidateQuery } from '@/services/query-client'
import type { ProxyGroupView, ResolvedProxyMember } from '@/types/proxy-view'

import { AiManualNodesDialog } from './ai-manual-dialog'
import {
  formatCountryDisplay,
  isRealProxyNode,
  loadCustomSitesFromStorage,
  loadSelectedSitesFromStorage,
  PRESET_AI_SITES,
  saveCustomSitesToStorage,
  saveSelectedSitesToStorage,
  testNodeLatency,
  type AISiteOption,
} from './ai-sites-data'
import { AiSitesDialog } from './ai-sites-dialog'

interface Props {
  group?: ProxyGroupView
  allMembers?: ResolvedProxyMember[]
  onRefresh?: () => void
}

interface TestItemState {
  nodeName: string
  status: 'pending' | 'testing' | 'done' | 'failed'
  aiResult?: AiUnlockResult
  ippureResult?: IpPureInfo
  delay?: number
  isTimeout?: boolean
}

export const AIGroupToolbar = ({ group, allMembers, onRefresh }: Props) => {
  const theme = useTheme()
  const { proxyView } = useProxiesData()

  const [openModal, setOpenModal] = useState(false)
  const [isMinimized, setIsMinimized] = useState(false)
  const [modalMode, setModalMode] = useState<'ai' | 'ippure'>('ai')
  const [isRunning, setIsRunning] = useState(false)
  const abortControllerRef = useRef<boolean>(false)

  const [testList, setTestList] = useState<TestItemState[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)

  // 弹窗选择/管理与自定义 AI 网站
  const [openSitesDialog, setOpenSitesDialog] = useState(false)
  const [openManualDialog, setOpenManualDialog] = useState(false)
  const [customSites, setCustomSites] = useState<AISiteOption[]>(
    loadCustomSitesFromStorage,
  )

  const allAvailableSites = useMemo<AISiteOption[]>(() => {
    return [...PRESET_AI_SITES, ...customSites]
  }, [customSites])

  const [selectedSites, setSelectedSites] = useState<string[]>(() => {
    const custom = loadCustomSitesFromStorage()
    return loadSelectedSitesFromStorage([...PRESET_AI_SITES, ...custom])
  })

  const selectedSitesSummary = useMemo(() => {
    if (selectedSites.length === 0) return '未勾选任何测试网站'
    const names = selectedSites
      .map((id) => allAvailableSites.find((s) => s.id === id)?.name)
      .filter(Boolean)
    return (
      names.slice(0, 4).join('、') +
      (names.length > 4 ? ` 等 ${names.length} 个网站` : '')
    )
  }, [selectedSites, allAvailableSites])

  const aiGroup = useMemo(() => {
    return group ?? proxyView?.groups?.find((g) => g.name === 'AI分组')
  }, [group, proxyView?.groups])

  // 获取可测试的真实代理节点列表
  const getCandidateNodes = useCallback(() => {
    const groupNames = new Set(proxyView?.groups?.map((g) => g.name) || [])
    groupNames.add('AI分组')
    groupNames.add('GLOBAL')

    // 1. 优先从 proxyView.records 中取真实节点名称 (检查 record.type 和 record.name)
    if (proxyView?.records) {
      const records = Object.values(proxyView.records)
      const realNodeNames = records
        .filter((n) => isRealProxyNode(n.name, n.type, groupNames))
        .map((n) => n.name)
      const unique = Array.from(new Set(realNodeNames))
      if (unique.length > 0) return unique
    }
    // 2. 次选从 allMembers 中取
    if (allMembers && allMembers.length > 0) {
      const unique = Array.from(
        new Set(allMembers.map((m) => m.ref.name)),
      ).filter((n) => isRealProxyNode(n, undefined, groupNames))
      if (unique.length > 0) return unique
    }
    // 3. 否则从所有分组收集真实节点名称
    if (proxyView?.groups) {
      const groupNodes = proxyView.groups
        .filter(
          (g) =>
            g.name !== 'AI分组' && g.name !== 'GLOBAL' && g.name !== 'AI测试组',
        )
        .flatMap((g) => g.members.map((m) => m.name))
        .filter((n) => isRealProxyNode(n, undefined, groupNames))
      const unique = Array.from(new Set(groupNodes))
      if (unique.length > 0) return unique
    }
    // 4. 兜底当前组的成员
    return (aiGroup?.members || [])
      .map((m) => m.name)
      .filter((n) => isRealProxyNode(n, undefined, groupNames))
  }, [allMembers, aiGroup?.members, proxyView?.groups, proxyView?.records])

  // 打开 AI 测试弹窗
  const handleOpenAiTest = () => {
    if (isRunning) {
      setIsMinimized(false)
      setOpenModal(true)
      return
    }
    const candidates = getCandidateNodes()
    if (candidates.length === 0) {
      showNotice.error('未找到可用代理节点以进行测试')
      return
    }
    setModalMode('ai')
    setTestList(
      candidates.map((nodeName) => ({
        nodeName,
        status: 'pending',
      })),
    )
    setCurrentIndex(0)
    setIsMinimized(false)
    setOpenModal(true)
  }

  // 打开 IPPure 纯净度检测弹窗 (只测 AI 分组下的真实节点)
  const handleOpenIpPureTest = () => {
    if (isRunning) {
      setIsMinimized(false)
      setOpenModal(true)
      return
    }
    const groupNames = new Set(proxyView?.groups?.map((g) => g.name) || [])
    groupNames.add('AI分组')
    groupNames.add('GLOBAL')

    const aiMembers = (aiGroup?.members || [])
      .map((m) => m.name)
      .filter((n) => isRealProxyNode(n, undefined, groupNames))

    if (aiMembers.length === 0) {
      showNotice.error('AI 分组下暂无节点，请先进行 AI 节点测试以筛选可用节点')
      return
    }

    setModalMode('ippure')
    setTestList(
      aiMembers.map((nodeName) => ({
        nodeName,
        status: 'pending',
        ippureResult: aiGroupService.getCachedIpPure(nodeName),
      })),
    )
    setCurrentIndex(0)
    setIsMinimized(false)
    setOpenModal(true)
  }

  // 执行测试循环
  const startTesting = async () => {
    if (testList.length === 0) return
    if (modalMode === 'ai' && selectedSites.length === 0) {
      showNotice.error('请至少勾选一个 AI 测试网站')
      return
    }
    setIsRunning(true)
    abortControllerRef.current = false

    const updatedList = [...testList]

    for (let i = 0; i < updatedList.length; i++) {
      if (abortControllerRef.current) break

      const currentItem = updatedList[i]
      if (!currentItem) continue

      setCurrentIndex(i)
      currentItem.status = 'testing'
      setTestList([...updatedList])

      const nodeName = currentItem.nodeName

      try {
        if (modalMode === 'ai') {
          // 1. 专门并发测试该节点对用户勾选的常用或自定义 AI 网站的解锁情况
          const targets = selectedSites.map((id) => {
            const item = allAvailableSites.find((s) => s.id === id)
            return item?.domain || item?.name || id
          })
          const aiRes = await aiGroupService.checkNodeAiUnlock(
            nodeName,
            targets,
          )
          currentItem.aiResult = aiRes

          // 2. 只有所选网站【全部通过】的节点，才测试延迟与 IP 纯净度
          if (aiRes.qualified) {
            // 用户硬性要求：每次加入后，也要测试下延迟速度如何，如果是timeout就不要加入
            const delay = await testNodeLatency(nodeName)
            currentItem.delay = delay
            if (delay <= 0) {
              currentItem.isTimeout = true
              if (currentItem.aiResult) {
                currentItem.aiResult.statusText = '全部通过(延迟超时)'
                currentItem.aiResult.qualified = false
              }
            } else {
              currentItem.isTimeout = false
              delayManager.setDelay(nodeName, 'AI分组', delay)
              delayManager.setDelay(nodeName, '', delay)
              aiGroupService.setNodeDelay(nodeName, delay)
              try {
                const ipRes = await aiGroupService.checkNodeIpPure(nodeName)
                currentItem.ippureResult = ipRes
              } catch (ipErr) {
                console.error(`IPPure 测分失败 ${nodeName}:`, ipErr)
              }
            }
          }
          currentItem.status = 'done'
        } else {
          const delay = await testNodeLatency(nodeName)
          currentItem.delay = delay
          currentItem.isTimeout = delay <= 0
          if (delay > 0) {
            delayManager.setDelay(nodeName, 'AI分组', delay)
            delayManager.setDelay(nodeName, '', delay)
            aiGroupService.setNodeDelay(nodeName, delay)
          }
          const ipRes = await aiGroupService.checkNodeIpPure(nodeName)
          currentItem.ippureResult = ipRes
          currentItem.status = 'done'
        }
      } catch (err) {
        console.error(`测试节点 ${nodeName} 失败:`, err)
        currentItem.status = 'failed'
      }

      setTestList([...updatedList])
      // 极小间隔让渲染帧刷新
      await new Promise((r) => setTimeout(r, 20))
    }

    setIsRunning(false)

    // 如果是 AI 测试完成，只有【全部通过且未超时】的节点才自动加入 AI 分组
    if (modalMode === 'ai' && !abortControllerRef.current) {
      const qualifiedItems = updatedList.filter(
        (item) =>
          item.aiResult?.qualified && !item.isTimeout && (item.delay || 0) > 0,
      )
      const qualified = qualifiedItems.map((item) => item.nodeName)

      if (qualified.length > 0) {
        try {
          const customDomains = customSites.map((s) => s.domain).filter(Boolean)
          const manualNodes = aiGroupService.getManualNodes()
          const finalQualified = Array.from(
            new Set([...manualNodes, ...qualified]),
          )
          await aiGroupService.saveAiNodes(finalQualified, customDomains)
          await enhanceProfiles()

          // 依据 3 种优选策略选择目标节点
          const previousNode = aiGroup?.now
          const autoRefreshCfg = aiGroupService.getAutoRefreshConfig()
          const strategy = autoRefreshCfg.strategy || 'keep_previous'
          let targetNode = qualified[0]
          let strategyDesc = ''

          if (strategy === 'keep_previous') {
            // 选项1：保持上一次
            if (previousNode && qualified.includes(previousNode)) {
              targetNode = previousNode
              strategyDesc = `保持当前节点：${targetNode}`
            } else {
              const sorted = [...qualifiedItems].sort(
                (a, b) => (a.delay || 9999) - (b.delay || 9999),
              )
              targetNode = sorted[0].nodeName
              strategyDesc = `原节点不可用/超时，已切换至最快节点：${targetNode} (${sorted[0].delay}ms)`
            }
          } else if (strategy === 'ip_pure') {
            // 选项2：IP纯净优先（纯净度降序，并列按延迟升序）
            const sorted = [...qualifiedItems].sort((a, b) => {
              const pureA = a.ippureResult?.pureScore ?? 0
              const pureB = b.ippureResult?.pureScore ?? 0
              if (pureB !== pureA) return pureB - pureA
              return (a.delay || 9999) - (b.delay || 9999)
            })
            targetNode = sorted[0].nodeName
            strategyDesc = `IP纯净优先：${targetNode} (纯净度 ${sorted[0].ippureResult?.pureScore ?? 0}%, 延迟 ${sorted[0].delay}ms)`
          } else {
            // 选项3：延迟第一（延迟升序）
            const sorted = [...qualifiedItems].sort(
              (a, b) => (a.delay || 9999) - (b.delay || 9999),
            )
            targetNode = sorted[0].nodeName
            strategyDesc = `延迟第一：${targetNode} (${sorted[0].delay}ms)`
          }

          try {
            await selectNodeForGroup('AI分组', targetNode)
          } catch (selErr) {
            console.warn('自动切换 AI 分组选中节点失败:', selErr)
          }

          const delayMap: Record<string, number> = {}
          qualifiedItems.forEach((item) => {
            if (item.delay && item.delay > 0) {
              delayMap[item.nodeName] = item.delay
            }
          })
          aiGroupService.saveNodeDelays(delayMap)
          delayManager.queueGroupNotification('AI分组')

          await revalidateQuery(['getProxyView'])
          onRefresh?.()

          showNotice.success(
            `测试完成！已将 ${qualified.length} 个非超时合格节点覆盖更新至 AI 分组（${strategyDesc}）`,
          )
        } catch (e) {
          console.error('自动同步 AI 节点失败:', e)
        }
      } else {
        showNotice.info('测试完成，未发现全部通过且未超时的节点')
      }
    }
  }

  const stopTesting = () => {
    abortControllerRef.current = true
    setIsRunning(false)
  }

  // 最小化到后台运行
  const handleMinimize = () => {
    setIsMinimized(true)
    setOpenModal(false)
    if (!isRunning && completedCount === 0) {
      void startTesting()
    }
  }

  // 手动应用已选/合格节点到 AI 分组（覆盖更新，只有非超时合格节点才可以加入）
  const handleApplyQualified = async () => {
    const qualifiedItems = testList.filter(
      (item) =>
        item.aiResult?.qualified && !item.isTimeout && (item.delay || 0) > 0,
    )
    const qualified = qualifiedItems.map((item) => item.nodeName)

    if (qualified.length === 0) {
      showNotice.error('当前无可用的非超时合格节点可覆盖更新')
      return
    }

    try {
      const customDomains = customSites.map((s) => s.domain).filter(Boolean)
      const manualNodes = aiGroupService.getManualNodes()
      const finalQualified = Array.from(new Set([...manualNodes, ...qualified]))
      await aiGroupService.saveAiNodes(finalQualified, customDomains)
      await enhanceProfiles()

      const previousNode = aiGroup?.now
      const autoRefreshCfg = aiGroupService.getAutoRefreshConfig()
      const strategy = autoRefreshCfg.strategy || 'keep_previous'
      let targetNode = qualified[0]
      let strategyDesc = ''

      if (strategy === 'keep_previous') {
        if (previousNode && qualified.includes(previousNode)) {
          targetNode = previousNode
          strategyDesc = `保持当前节点：${targetNode}`
        } else {
          const sorted = [...qualifiedItems].sort(
            (a, b) => (a.delay || 9999) - (b.delay || 9999),
          )
          targetNode = sorted[0].nodeName
          strategyDesc = `原节点不可用/超时，已切换至最快节点：${targetNode} (${sorted[0].delay}ms)`
        }
      } else if (strategy === 'ip_pure') {
        const sorted = [...qualifiedItems].sort((a, b) => {
          const pureA = a.ippureResult?.pureScore ?? 0
          const pureB = b.ippureResult?.pureScore ?? 0
          if (pureB !== pureA) return pureB - pureA
          return (a.delay || 9999) - (b.delay || 9999)
        })
        targetNode = sorted[0].nodeName
        strategyDesc = `IP纯净优先：${targetNode} (纯净度 ${sorted[0].ippureResult?.pureScore ?? 0}%, 延迟 ${sorted[0].delay}ms)`
      } else {
        const sorted = [...qualifiedItems].sort(
          (a, b) => (a.delay || 9999) - (b.delay || 9999),
        )
        targetNode = sorted[0].nodeName
        strategyDesc = `延迟第一：${targetNode} (${sorted[0].delay}ms)`
      }

      try {
        await selectNodeForGroup('AI分组', targetNode)
      } catch (selErr) {
        console.warn('切换 AI 分组选中节点失败:', selErr)
      }

      const delayMap: Record<string, number> = {}
      qualifiedItems.forEach((item) => {
        if (item.delay && item.delay > 0) {
          delayMap[item.nodeName] = item.delay
        }
      })
      aiGroupService.saveNodeDelays(delayMap)
      delayManager.queueGroupNotification('AI分组')

      await revalidateQuery(['getProxyView'])
      onRefresh?.()

      showNotice.success(
        `已将 ${qualified.length} 个非超时合格节点覆盖更新至 AI 分组（${strategyDesc}）`,
      )
      setOpenModal(false)
    } catch (err: any) {
      showNotice.error('保存 AI 节点失败', err)
    }
  }

  const completedCount = testList.filter(
    (item) => item.status === 'done' || item.status === 'failed',
  ).length
  const allPassedCount = testList.filter(
    (item) =>
      item.aiResult?.qualified && !item.isTimeout && (item.delay || 0) > 0,
  ).length
  const timeoutCount = testList.filter((item) => item.isTimeout).length
  const partialCount = testList.filter(
    (item) => item.aiResult?.statusText === '部分通过',
  ).length
  const allFailedCount = testList.filter(
    (item) =>
      item.aiResult?.statusText === '全部不通过' || item.status === 'failed',
  ).length
  const progressPercent =
    testList.length > 0 ? (completedCount / testList.length) * 100 : 0

  return (
    <>
      <Stack
        direction="row"
        spacing={0.75}
        sx={{ ml: 1, alignItems: 'center' }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Button
          size="small"
          variant="contained"
          color="primary"
          onClick={(e) => {
            e.stopPropagation()
            handleOpenAiTest()
          }}
          startIcon={<AutoAwesomeRounded fontSize="small" />}
          sx={{
            fontSize: '12px',
            textTransform: 'none',
            px: 1.25,
            py: 0.25,
            height: '28px',
            fontWeight: 600,
            boxShadow: 'none',
            borderRadius: 1.5,
          }}
        >
          AI 节点测试
        </Button>

        <Button
          size="small"
          variant="outlined"
          color="primary"
          onClick={(e) => {
            e.stopPropagation()
            setOpenSitesDialog(true)
          }}
          startIcon={<LanguageRounded fontSize="small" />}
          sx={{
            fontSize: '12px',
            textTransform: 'none',
            px: 1.25,
            py: 0.25,
            height: '28px',
            fontWeight: 500,
            borderRadius: 1.5,
          }}
        >
          AI 网站配置
        </Button>

        <Button
          size="small"
          variant="outlined"
          color="inherit"
          onClick={(e) => {
            e.stopPropagation()
            handleOpenIpPureTest()
          }}
          startIcon={<SecurityRounded fontSize="small" color="info" />}
          sx={{
            fontSize: '12px',
            textTransform: 'none',
            px: 1.25,
            py: 0.25,
            height: '28px',
            fontWeight: 500,
            borderRadius: 1.5,
          }}
        >
          测环境分
        </Button>

        <Button
          size="small"
          variant="outlined"
          color="primary"
          onClick={(e) => {
            e.stopPropagation()
            setOpenManualDialog(true)
          }}
          startIcon={<PlaylistAddCheckRounded fontSize="small" />}
          sx={{
            fontSize: '12px',
            textTransform: 'none',
            px: 1.25,
            py: 0.25,
            height: '28px',
            fontWeight: 500,
            borderRadius: 1.5,
          }}
        >
          手动加节点
        </Button>
      </Stack>

      <Dialog
        open={openModal}
        onClose={isRunning ? undefined : () => setOpenModal(false)}
        maxWidth="sm"
        fullWidth
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        slotProps={{
          paper: {
            onClick: (e: React.MouseEvent) => e.stopPropagation(),
            onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
            sx: { borderRadius: 2, p: 1 },
          },
        }}
      >
        <DialogTitle
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            pb: 1,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {modalMode === 'ai' ? (
              <AutoAwesomeRounded color="primary" />
            ) : (
              <SecurityRounded color="info" />
            )}
            <Typography variant="h6" sx={{ fontWeight: 600, fontSize: '18px' }}>
              {modalMode === 'ai'
                ? 'AI 专用节点测试'
                : 'IP for AI 环境质量检测 (ipforai.cc)'}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                handleMinimize()
              }}
              title="后台运行（微缩窗口）"
            >
              <PictureInPictureAltRounded fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                if (isRunning) {
                  handleMinimize()
                } else {
                  setOpenModal(false)
                }
              }}
              title={isRunning ? '后台运行' : '关闭'}
            >
              <CloseRounded />
            </IconButton>
          </Box>
        </DialogTitle>

        <DialogContent
          dividers
          sx={{ pt: 1.5 }}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {modalMode === 'ai' ? (
            <Alert severity="info" sx={{ mb: 1.5, fontSize: '12.5px' }}>
              测试节点对所选常用 AI 编程网站的解锁支持（采用{' '}
              <b>ipforai.cc/chatgpt-check</b> 真实出口与多源画像口径）。
              <b>
                只有所选网站「全部通过」的节点，才会一起测试 IP for AI
                环境质量分并覆盖更新到【AI分组】
              </b>
              。
            </Alert>
          ) : (
            <Alert severity="info" sx={{ mb: 1.5, fontSize: '12.5px' }}>
              通过 <b>ipforai.cc/chatgpt-check</b> 检测 <b>AI分组下节点</b> 的
              ChatGPT 实际出口 IP、机房/家宽属性、CF 边缘与环境质量分。
            </Alert>
          )}

          {/* AI 工具网站紧凑摘要与弹窗选择入口 */}
          {modalMode === 'ai' && (
            <Box
              sx={{
                mb: 2,
                p: 1.5,
                px: 2,
                borderRadius: 2,
                bgcolor: (t) =>
                  t.palette.mode === 'dark'
                    ? 'rgba(255, 255, 255, 0.04)'
                    : 'rgba(0, 0, 0, 0.02)',
                border: (t) =>
                  `1px solid ${
                    t.palette.mode === 'dark'
                      ? 'rgba(255, 255, 255, 0.08)'
                      : 'rgba(0, 0, 0, 0.06)'
                  }`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 1.5,
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.25,
                  minWidth: 0,
                }}
              >
                <Box
                  sx={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    bgcolor: (t) => alpha(t.palette.primary.main, 0.12),
                    color: 'primary.main',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <LanguageRounded fontSize="small" />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    variant="subtitle2"
                    sx={{ fontWeight: 700, fontSize: '14px' }}
                  >
                    AI 测试目标网站（已选 {selectedSites.length} 个）
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                      fontSize: '11.5px',
                      display: 'block',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      maxWidth: { xs: 260, sm: 380 },
                    }}
                  >
                    {selectedSitesSummary}
                  </Typography>
                </Box>
              </Box>

              <Button
                size="small"
                variant="outlined"
                disabled={isRunning}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpenSitesDialog(true)
                }}
                onMouseDown={(e) => e.stopPropagation()}
                startIcon={<TuneRounded fontSize="small" />}
                sx={{
                  borderRadius: 2,
                  textTransform: 'none',
                  fontSize: '12px',
                  fontWeight: 600,
                  px: 1.75,
                  height: 32,
                }}
              >
                选择与自定义
              </Button>
            </Box>
          )}

          {/* 进度条 */}
          <Box sx={{ mb: 2 }}>
            <Box
              sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}
            >
              <Typography variant="caption" color="text.secondary">
                检测进度: {completedCount} / {testList.length}
              </Typography>
              {modalMode === 'ai' && (
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 600, color: 'success.main' }}
                  >
                    全部通过: {allPassedCount}
                  </Typography>
                  {timeoutCount > 0 && (
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 600, color: 'error.main' }}
                    >
                      延迟超时: {timeoutCount}
                    </Typography>
                  )}
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 600, color: 'warning.main' }}
                  >
                    部分通过: {partialCount}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 600, color: 'error.main' }}
                  >
                    全部不通过: {allFailedCount}
                  </Typography>
                </Box>
              )}
            </Box>
            <LinearProgress
              variant="determinate"
              value={progressPercent}
              sx={{ height: 6, borderRadius: 3 }}
            />
          </Box>

          {/* 节点检测列表 */}
          <List
            dense
            disablePadding
            sx={{
              maxHeight: 340,
              overflowY: 'auto',
              border: '1px solid rgba(128,128,128,0.15)',
              borderRadius: 1.5,
              p: 0.5,
            }}
          >
            {testList.map((item, idx) => {
              const rating = aiGroupService.getRating(
                item.ippureResult?.fraudScore,
                item.ippureResult?.levelLabel,
              )
              return (
                <ListItem
                  key={item.nodeName}
                  sx={{
                    borderRadius: 1,
                    mb: 0.5,
                    bgcolor:
                      idx === currentIndex && isRunning
                        ? alpha(theme.palette.primary.main, 0.08)
                        : 'transparent',
                  }}
                >
                  <ListItemText
                    primary={
                      <Box
                        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
                      >
                        <Typography
                          variant="body2"
                          sx={{ fontWeight: 500, fontSize: '13px' }}
                        >
                          {item.nodeName}
                        </Typography>
                        {item.delay !== undefined && (
                          <Chip
                            size="small"
                            variant="outlined"
                            label={item.isTimeout ? '超时' : `${item.delay}ms`}
                            sx={{
                              height: 18,
                              fontSize: '10px',
                              fontWeight: 600,
                              borderColor: item.isTimeout
                                ? 'error.main'
                                : item.delay < 300
                                  ? 'success.main'
                                  : item.delay < 800
                                    ? 'warning.main'
                                    : 'text.disabled',
                              color: item.isTimeout
                                ? 'error.main'
                                : item.delay < 300
                                  ? 'success.main'
                                  : item.delay < 800
                                    ? 'warning.main'
                                    : 'text.secondary',
                            }}
                          />
                        )}
                      </Box>
                    }
                    secondary={
                      modalMode === 'ai' ? (
                        item.aiResult ? (
                          <Box sx={{ mt: 0.25, fontSize: '11px' }}>
                            <Box
                              sx={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: 1.25,
                              }}
                            >
                              {item.aiResult.items &&
                              item.aiResult.items.length > 0 ? (
                                item.aiResult.items.map((site) => (
                                  <span key={site.name}>
                                    {site.name}:{' '}
                                    <b
                                      style={{
                                        color: site.ok ? '#2e7d32' : '#d32f2f',
                                      }}
                                    >
                                      {site.ok
                                        ? `成功 ${site.region || ''}`
                                        : site.status || '失败'}
                                    </b>
                                  </span>
                                ))
                              ) : (
                                <>
                                  <span>
                                    ChatGPT:{' '}
                                    <b
                                      style={{
                                        color: item.aiResult.gptOk
                                          ? '#2e7d32'
                                          : '#d32f2f',
                                      }}
                                    >
                                      {item.aiResult.gptOk
                                        ? `成功 ${item.aiResult.gptRegion || ''}`
                                        : item.aiResult.gptStatus}
                                    </b>
                                  </span>
                                  <span>
                                    Gemini:{' '}
                                    <b
                                      style={{
                                        color: item.aiResult.geminiOk
                                          ? '#2e7d32'
                                          : '#d32f2f',
                                      }}
                                    >
                                      {item.aiResult.geminiOk
                                        ? `成功 ${item.aiResult.geminiRegion || ''}`
                                        : item.aiResult.geminiStatus}
                                    </b>
                                  </span>
                                </>
                              )}
                            </Box>
                            {item.isTimeout ? (
                              <Box
                                sx={{
                                  mt: 0.5,
                                  color: 'error.main',
                                  fontWeight: 600,
                                }}
                              >
                                ⚠️ 节点延迟测速超时，绝不加入 AI分组
                              </Box>
                            ) : item.aiResult.qualified && item.ippureResult ? (
                              <Box
                                sx={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 1,
                                  mt: 0.5,
                                }}
                              >
                                <span
                                  style={{
                                    color: rating.color,
                                    fontWeight: 600,
                                  }}
                                >
                                  {rating.text}
                                </span>
                                <span>
                                  出口 IP:{' '}
                                  {formatCountryDisplay(
                                    item.ippureResult.countryCode,
                                    item.ippureResult.country,
                                  ) ||
                                    item.ippureResult.ip ||
                                    '-'}
                                  {item.ippureResult.ip &&
                                  formatCountryDisplay(
                                    item.ippureResult.countryCode,
                                    item.ippureResult.country,
                                  )
                                    ? ` (${item.ippureResult.ip})`
                                    : ''}
                                </span>
                                {item.ippureResult.isResidential && (
                                  <span style={{ color: '#4caf50' }}>
                                    原生住宅 IP
                                  </span>
                                )}
                              </Box>
                            ) : null}
                          </Box>
                        ) : null
                      ) : (
                        <Box sx={{ mt: 0.25, fontSize: '11px' }}>
                          {item.ippureResult && (
                            <Box
                              sx={{
                                display: 'flex',
                                gap: 1,
                                alignItems: 'center',
                              }}
                            >
                              <span
                                style={{
                                  color: rating.color,
                                  fontWeight: 600,
                                }}
                              >
                                {rating.text}
                              </span>
                              <span>
                                出口 IP:{' '}
                                {formatCountryDisplay(
                                  item.ippureResult.countryCode,
                                  item.ippureResult.country,
                                ) ||
                                  item.ippureResult.ip ||
                                  '-'}
                                {item.ippureResult.ip &&
                                formatCountryDisplay(
                                  item.ippureResult.countryCode,
                                  item.ippureResult.country,
                                )
                                  ? ` (${item.ippureResult.ip})`
                                  : ''}
                              </span>
                              {item.ippureResult.isResidential && (
                                <span style={{ color: '#4caf50' }}>
                                  原生住宅 IP
                                </span>
                              )}
                            </Box>
                          )}
                          {item.isTimeout && (
                            <Box sx={{ mt: 0.5, color: 'error.main' }}>
                              ⚠️ 节点延迟测速超时
                            </Box>
                          )}
                        </Box>
                      )
                    }
                  />

                  {/* 状态徽章：显示 全部通过 / 超时未通过 / 部分通过 / 全部不通过 */}
                  {item.status === 'testing' && (
                    <CircularProgress size={16} thickness={5} sx={{ mr: 1 }} />
                  )}
                  {item.status === 'done' && modalMode === 'ai' && (
                    <Chip
                      size="small"
                      label={
                        item.isTimeout
                          ? '超时未通过'
                          : item.aiResult?.statusText ||
                            (item.aiResult?.qualified
                              ? '全部通过'
                              : '全部不通过')
                      }
                      sx={{
                        height: 22,
                        fontSize: '11px',
                        fontWeight: 600,
                        bgcolor:
                          !item.isTimeout &&
                          (item.aiResult?.statusText === '全部通过' ||
                            (!item.aiResult?.statusText &&
                              item.aiResult?.qualified))
                            ? 'rgba(46, 125, 50, 0.15)'
                            : item.isTimeout ||
                                item.aiResult?.statusText === '全部不通过'
                              ? 'rgba(211, 47, 47, 0.15)'
                              : 'rgba(237, 108, 2, 0.15)',
                        color:
                          !item.isTimeout &&
                          (item.aiResult?.statusText === '全部通过' ||
                            (!item.aiResult?.statusText &&
                              item.aiResult?.qualified))
                            ? '#2e7d32'
                            : item.isTimeout ||
                                item.aiResult?.statusText === '全部不通过'
                              ? '#d32f2f'
                              : '#ed6c02',
                        border: `1px solid ${
                          !item.isTimeout &&
                          (
                            item.aiResult?.statusText === '全部通过' ||
                              (!item.aiResult?.statusText &&
                                item.aiResult?.qualified)
                          )
                            ? alpha('#2e7d32', 0.4)
                            : item.isTimeout ||
                                item.aiResult?.statusText === '全部不通过'
                              ? alpha('#d32f2f', 0.4)
                              : alpha('#ed6c02', 0.4)
                        }`,
                      }}
                    />
                  )}
                  {item.status === 'done' && modalMode === 'ippure' && (
                    <Chip
                      size="small"
                      label={item.isTimeout ? '超时' : rating.text}
                      sx={{
                        height: 22,
                        fontSize: '11px',
                        fontWeight: 600,
                        bgcolor: item.isTimeout
                          ? 'rgba(211, 47, 47, 0.15)'
                          : rating.bgColor,
                        color: item.isTimeout ? '#d32f2f' : rating.color,
                        border: `1px solid ${alpha(item.isTimeout ? '#d32f2f' : rating.color, 0.3)}`,
                      }}
                    />
                  )}
                  {item.status === 'failed' && (
                    <Chip
                      size="small"
                      label="失败"
                      color="error"
                      variant="outlined"
                      sx={{ height: 22, fontSize: '11px' }}
                    />
                  )}
                </ListItem>
              )
            })}
          </List>
        </DialogContent>

        <DialogActions
          sx={{ p: 1.5, justifyContent: 'space-between' }}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {/* 左下角：后台运行按钮 */}
            {isRunning ? (
              <Button
                variant="outlined"
                color="primary"
                size="small"
                onClick={(e) => {
                  e.stopPropagation()
                  handleMinimize()
                }}
                onMouseDown={(e) => e.stopPropagation()}
                startIcon={<PictureInPictureAltRounded />}
                sx={{
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: '12px',
                }}
              >
                后台运行
              </Button>
            ) : completedCount === 0 ? (
              <Button
                variant="outlined"
                color="primary"
                size="small"
                onClick={(e) => {
                  e.stopPropagation()
                  handleMinimize()
                }}
                onMouseDown={(e) => e.stopPropagation()}
                startIcon={<PictureInPictureAltRounded />}
                sx={{
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: '12px',
                }}
              >
                后台运行
              </Button>
            ) : null}

            {modalMode === 'ai' && allPassedCount > 0 && !isRunning && (
              <Button
                variant="contained"
                color="success"
                size="small"
                onClick={(e) => {
                  e.stopPropagation()
                  handleApplyQualified()
                }}
                sx={{
                  textTransform: 'none',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                覆盖更新到 AI分组 ({allPassedCount})
              </Button>
            )}
          </Box>

          <Stack direction="row" spacing={1}>
            {isRunning ? (
              <Button
                variant="outlined"
                color="error"
                size="small"
                onClick={(e) => {
                  e.stopPropagation()
                  stopTesting()
                }}
                startIcon={<StopRounded />}
              >
                停止测试
              </Button>
            ) : (
              <Button
                variant="contained"
                color="primary"
                size="small"
                onClick={(e) => {
                  e.stopPropagation()
                  startTesting()
                }}
                startIcon={<PlayArrowRounded />}
              >
                {completedCount > 0 ? '重新开始' : '开始测试'}
              </Button>
            )}
            <Button
              variant="outlined"
              color="inherit"
              size="small"
              onClick={(e) => {
                e.stopPropagation()
                if (isRunning) {
                  handleMinimize()
                } else {
                  setOpenModal(false)
                }
              }}
            >
              {isRunning ? '后台运行' : '关闭'}
            </Button>
          </Stack>
        </DialogActions>
      </Dialog>

      {/* 最小化后台运行浮动微缩窗口 */}
      {isMinimized && (
        <Paper
          elevation={12}
          onClick={() => {
            setOpenModal(true)
            setIsMinimized(false)
          }}
          sx={{
            position: 'fixed',
            bottom: 24,
            right: 28,
            zIndex: (t) => t.zIndex.modal + 10,
            width: 360,
            maxWidth: 'calc(100vw - 48px)',
            p: 2,
            borderRadius: 3,
            border: '1px solid',
            borderColor: (t) =>
              t.palette.mode === 'dark'
                ? 'rgba(255, 255, 255, 0.12)'
                : 'rgba(0, 0, 0, 0.08)',
            bgcolor: (t) =>
              t.palette.mode === 'dark'
                ? 'rgba(30, 30, 36, 0.94)'
                : 'rgba(255, 255, 255, 0.96)',
            backdropFilter: 'blur(16px)',
            boxShadow: (t) =>
              t.palette.mode === 'dark'
                ? '0 12px 36px rgba(0, 0, 0, 0.55)'
                : '0 12px 30px rgba(0, 0, 0, 0.16)',
            cursor: 'pointer',
            transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
            '&:hover': {
              transform: 'translateY(-2px)',
              boxShadow: (t) =>
                t.palette.mode === 'dark'
                  ? '0 16px 48px rgba(0, 0, 0, 0.65)'
                  : '0 16px 36px rgba(0, 0, 0, 0.22)',
            },
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: 1,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <AutoAwesomeRounded
                sx={{
                  color: 'primary.main',
                  fontSize: 20,
                  animation: isRunning ? 'spin 3s linear infinite' : 'none',
                  '@keyframes spin': {
                    '0%': { transform: 'rotate(0deg) scale(1)' },
                    '50%': { transform: 'rotate(180deg) scale(1.15)' },
                    '100%': { transform: 'rotate(360deg) scale(1)' },
                  },
                }}
              />
              <Typography
                variant="subtitle2"
                sx={{ fontWeight: 700, fontSize: '13.5px' }}
              >
                {isRunning ? 'AI 节点测试后台运行中' : 'AI 节点测试已完成'}
              </Typography>
            </Box>

            <Stack
              direction="row"
              spacing={0.5}
              onClick={(e) => e.stopPropagation()}
            >
              <IconButton
                size="small"
                onClick={() => {
                  setOpenModal(true)
                  setIsMinimized(false)
                }}
                title="展开详情"
                sx={{ p: 0.5 }}
              >
                <OpenInFullRounded sx={{ fontSize: 16 }} />
              </IconButton>
              {isRunning ? (
                <IconButton
                  size="small"
                  color="error"
                  onClick={stopTesting}
                  title="停止测试"
                  sx={{ p: 0.5 }}
                >
                  <StopRounded sx={{ fontSize: 18 }} />
                </IconButton>
              ) : (
                <IconButton
                  size="small"
                  onClick={() => setIsMinimized(false)}
                  title="关闭"
                  sx={{ p: 0.5 }}
                >
                  <CloseRounded sx={{ fontSize: 16 }} />
                </IconButton>
              )}
            </Stack>
          </Box>

          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: 0.5,
            }}
          >
            <Typography
              variant="caption"
              sx={{ color: 'text.secondary', fontWeight: 600 }}
            >
              检测进度: {completedCount} / {testList.length}
            </Typography>
            <Typography
              variant="caption"
              sx={{ color: 'primary.main', fontWeight: 700 }}
            >
              {Math.round(progressPercent)}%
            </Typography>
          </Box>

          <LinearProgress
            variant="determinate"
            value={progressPercent}
            sx={{
              height: 5,
              borderRadius: 3,
              mb: 1.25,
              bgcolor: (t) => alpha(t.palette.primary.main, 0.15),
            }}
          />

          <Stack
            direction="row"
            spacing={0.75}
            sx={{ mb: 1, flexWrap: 'wrap', gap: 0.5 }}
          >
            <Chip
              size="small"
              label={`全部通过: ${allPassedCount}`}
              sx={{
                height: 20,
                fontSize: '11px',
                fontWeight: 600,
                bgcolor: 'rgba(46, 125, 50, 0.15)',
                color: '#2e7d32',
              }}
            />
            {timeoutCount > 0 && (
              <Chip
                size="small"
                label={`超时: ${timeoutCount}`}
                sx={{
                  height: 20,
                  fontSize: '11px',
                  fontWeight: 600,
                  bgcolor: 'rgba(211, 47, 47, 0.15)',
                  color: '#d32f2f',
                }}
              />
            )}
            <Chip
              size="small"
              label={`部分通过: ${partialCount}`}
              sx={{
                height: 20,
                fontSize: '11px',
                fontWeight: 600,
                bgcolor: 'rgba(237, 108, 2, 0.15)',
                color: '#ed6c02',
              }}
            />
            <Chip
              size="small"
              label={`全部不通过: ${allFailedCount}`}
              sx={{
                height: 20,
                fontSize: '11px',
                fontWeight: 600,
                bgcolor: 'rgba(211, 47, 47, 0.15)',
                color: '#d32f2f',
              }}
            />
          </Stack>

          {isRunning ? (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                fontSize: '11.5px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              正在测试: {testList[currentIndex]?.nodeName || '...'}
            </Typography>
          ) : allPassedCount > 0 ? (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.75,
                color: 'success.main',
              }}
            >
              <CheckCircleRounded sx={{ fontSize: 16 }} />
              <Typography
                variant="caption"
                sx={{ fontWeight: 700, fontSize: '11.5px' }}
              >
                已自动将全部通过的 {allPassedCount} 个节点覆盖更新至 AI分组
              </Typography>
            </Box>
          ) : (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                fontSize: '11.5px',
              }}
            >
              测试完成，未发现全部通过所选 AI 网站的节点
            </Typography>
          )}

          <Typography
            variant="caption"
            sx={{
              color: 'primary.main',
              fontSize: '10.5px',
              display: 'block',
              mt: 0.75,
              textAlign: 'right',
              opacity: 0.75,
            }}
          >
            点击卡片展开完整弹窗 ↗
          </Typography>
        </Paper>
      )}

      <AiSitesDialog
        open={openSitesDialog}
        onClose={() => setOpenSitesDialog(false)}
        selectedSites={selectedSites}
        onChangeSelectedSites={(newSelected) => {
          setSelectedSites(newSelected)
          saveSelectedSitesToStorage(newSelected)
        }}
        customSites={customSites}
        onChangeCustomSites={(newCustom) => {
          setCustomSites(newCustom)
          saveCustomSitesToStorage(newCustom)
        }}
      />

      <AiManualNodesDialog
        open={openManualDialog}
        onClose={() => setOpenManualDialog(false)}
        allCandidateNodes={getCandidateNodes()}
        onSuccess={() => {
          void revalidateQuery(['getProxyView'])
          onRefresh?.()
        }}
      />
    </>
  )
}
