import {
  AutoAwesomeRounded,
  CheckCircleRounded,
  CloseRounded,
  PlayArrowRounded,
  RadioButtonUncheckedRounded,
  SecurityRounded,
  StopRounded,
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
  Stack,
  Switch,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { useCallback, useRef, useState } from 'react'

import { useProxiesData } from '@/providers/app-data-context'
import {
  aiGroupService,
  type AiUnlockResult,
  type IpPureInfo,
} from '@/services/ai-group-service'
import { enhanceProfiles } from '@/services/cmds'
import { showNotice } from '@/services/notice-service'
import type { ProxyGroupView, ResolvedProxyMember } from '@/types/proxy-view'

interface Props {
  group: ProxyGroupView
  allMembers?: ResolvedProxyMember[]
  onRefresh?: () => void
}

interface TestItemState {
  nodeName: string
  status: 'pending' | 'testing' | 'done' | 'failed'
  aiResult?: AiUnlockResult
  ippureResult?: IpPureInfo
}

// 严格过滤非真实代理节点的伪节点、公告、规则以及策略组
const INVALID_NODE_TYPES = new Set([
  'compatible',
  'direct',
  'reject',
  'pass',
  'dns',
  'unknown',
])

const NOTICE_KEYWORDS = [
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

const isRealProxyNode = (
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

interface AISiteOption {
  id: string
  name: string
  domain: string
  desc: string
}

const AVAILABLE_AI_SITES: AISiteOption[] = [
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
    id: 'telegram',
    name: 'Telegram',
    domain: 'telegram.org',
    desc: '官方即时通信与 Bot API',
  },
  {
    id: 'grok',
    name: 'Grok (xAI)',
    domain: 'x.ai',
    desc: '马斯克 xAI 旗下智能助手',
  },
  {
    id: 'copilot',
    name: 'Copilot (微软)',
    domain: 'copilot.microsoft.com',
    desc: '微软 Copilot 助手与必应',
  },
  {
    id: 'perplexity',
    name: 'Perplexity AI',
    domain: 'perplexity.ai',
    desc: 'AI 智能学术搜索与问答',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek (深度求索)',
    domain: 'chat.deepseek.com',
    desc: '深度求索开源大模型平台',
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

const DEFAULT_SELECTED_SITES = ['chatgpt', 'gemini', 'telegram']

export const AIGroupToolbar = ({ group, allMembers, onRefresh }: Props) => {
  const theme = useTheme()
  const { proxyView } = useProxiesData()

  const [openModal, setOpenModal] = useState(false)
  const [modalMode, setModalMode] = useState<'ai' | 'ippure'>('ai')
  const [isRunning, setIsRunning] = useState(false)
  const abortControllerRef = useRef<boolean>(false)

  const [testList, setTestList] = useState<TestItemState[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)

  // 用户勾选需要测试的常用 AI 编程/工具网站（持久化记录）
  const [selectedSites, setSelectedSites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('clash_verge_ai_test_sites')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          const allIds = new Set(AVAILABLE_AI_SITES.map((s) => s.id))
          const valid = parsed
            .map((id: string) => {
              const lower = id.toLowerCase()
              if (lower.includes('chatgpt') || lower.includes('openai'))
                return 'chatgpt'
              if (lower.includes('claude')) return 'claude'
              if (lower.includes('gemini')) return 'gemini'
              if (lower.includes('telegram')) return 'telegram'
              if (lower.includes('grok')) return 'grok'
              if (lower.includes('copilot')) return 'copilot'
              if (lower.includes('perplexity')) return 'perplexity'
              if (lower.includes('deepseek')) return 'deepseek'
              if (lower.includes('midjourney')) return 'midjourney'
              if (lower.includes('poe')) return 'poe'
              return id
            })
            .filter((id: string) => allIds.has(id))
          if (valid.length > 0) return Array.from(new Set(valid))
        }
      }
    } catch {}
    return DEFAULT_SELECTED_SITES
  })

  const handleToggleSite = (siteId: string) => {
    if (isRunning) return
    setSelectedSites((prev) => {
      let next: string[]
      if (prev.includes(siteId)) {
        if (prev.length <= 1) {
          showNotice.info('至少需选择一个测试的 AI 网站')
          return prev
        }
        next = prev.filter((id) => id !== siteId)
      } else {
        next = [...prev, siteId]
      }
      try {
        localStorage.setItem('clash_verge_ai_test_sites', JSON.stringify(next))
      } catch {}
      return next
    })
  }

  const handleSelectAllSites = () => {
    if (isRunning) return
    const allIds = AVAILABLE_AI_SITES.map((s) => s.id)
    setSelectedSites(allIds)
    try {
      localStorage.setItem('clash_verge_ai_test_sites', JSON.stringify(allIds))
    } catch {}
  }

  const handleClearSites = () => {
    if (isRunning) return
    setSelectedSites([])
    try {
      localStorage.setItem('clash_verge_ai_test_sites', JSON.stringify([]))
    } catch {}
  }

  const handleResetDefaultSites = () => {
    if (isRunning) return
    setSelectedSites(DEFAULT_SELECTED_SITES)
    try {
      localStorage.setItem(
        'clash_verge_ai_test_sites',
        JSON.stringify(DEFAULT_SELECTED_SITES),
      )
    } catch {}
  }

  // 获取可测试的真实代理节点列表
  const getCandidateNodes = useCallback(() => {
    const groupNames = new Set(proxyView?.groups?.map((g) => g.name) || [])
    groupNames.add('AI分组')
    groupNames.add('GLOBAL')

    // 1. 优先从 proxyView.records 中取真实节点名称 (检查 record.type 和 record.name)
    if (proxyView?.records) {
      const names = Object.values(proxyView.records)
        .filter((n) => isRealProxyNode(n.name, n.type, groupNames))
        .map((n) => n.name)
      const unique = Array.from(new Set(names))
      if (unique.length > 0) return unique
    }
    // 2. 如果 allMembers 存在
    if (allMembers && allMembers.length > 0) {
      const names = allMembers
        .map((m) => m.ref.name)
        .filter((n) => isRealProxyNode(n, undefined, groupNames))
      const unique = Array.from(new Set(names))
      if (unique.length > 0) return unique
    }
    // 3. 否则从所有分组收集真实节点名称
    if (proxyView?.groups) {
      const groupNodes = proxyView.groups
        .filter((g) => g.name !== 'AI分组' && g.name !== 'GLOBAL')
        .flatMap((g) => g.members.map((m) => m.name))
        .filter((n) => isRealProxyNode(n, undefined, groupNames))
      const unique = Array.from(new Set(groupNodes))
      if (unique.length > 0) return unique
    }
    // 4. 兜底当前组的成员
    return group.members
      .map((m) => m.name)
      .filter((n) => isRealProxyNode(n, undefined, groupNames))
  }, [allMembers, group.members, proxyView?.groups, proxyView?.records])

  // 打开 AI 测试弹窗
  const handleOpenAiTest = () => {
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
    setOpenModal(true)
  }

  // 打开 IPPure 纯净度检测弹窗 (只测 AI 分组下的真实节点)
  const handleOpenIpPureTest = () => {
    const groupNames = new Set(proxyView?.groups?.map((g) => g.name) || [])
    groupNames.add('AI分组')
    groupNames.add('GLOBAL')

    const aiMembers = group.members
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

      setCurrentIndex(i)
      updatedList[i].status = 'testing'
      setTestList([...updatedList])

      const nodeName = updatedList[i].nodeName

      try {
        if (modalMode === 'ai') {
          // 1. 专门并发测试该节点对用户勾选的常用 AI 编程网站的解锁情况
          const aiRes = await aiGroupService.checkNodeAiUnlock(
            nodeName,
            selectedSites,
          )
          updatedList[i].aiResult = aiRes

          // 2. 只有所选网站【全部通过】的节点，才去 ippure 一起测试纯净度！
          if (aiRes.qualified) {
            try {
              const ipRes = await aiGroupService.checkNodeIpPure(nodeName)
              updatedList[i].ippureResult = ipRes
            } catch (ipErr) {
              console.error(`IPPure 测分失败 ${nodeName}:`, ipErr)
            }
          }
          updatedList[i].status = 'done'
        } else {
          const ipRes = await aiGroupService.checkNodeIpPure(nodeName)
          updatedList[i].ippureResult = ipRes
          updatedList[i].status = 'done'
        }
      } catch (err) {
        console.error(`测试节点 ${nodeName} 失败:`, err)
        updatedList[i].status = 'failed'
      }

      setTestList([...updatedList])
      // 极小间隔让渲染帧刷新
      await new Promise((r) => setTimeout(r, 20))
    }

    setIsRunning(false)

    // 如果是 AI 测试完成，只有【全部通过】的节点才自动加入 AI 分组
    if (modalMode === 'ai' && !abortControllerRef.current) {
      const qualified = updatedList
        .filter((item) => item.aiResult?.qualified)
        .map((item) => item.nodeName)

      if (qualified.length > 0) {
        try {
          await aiGroupService.saveAiNodes(qualified)
          await enhanceProfiles()
          onRefresh?.()
          showNotice.success(
            `测试完成！已自动将全部通过的 ${qualified.length} 个节点加入 AI 分组`,
          )
        } catch (e) {
          console.error('自动同步 AI 节点失败:', e)
        }
      } else {
        showNotice.info('测试完成，未发现全部通过所选 AI 网站的节点')
      }
    }
  }

  const stopTesting = () => {
    abortControllerRef.current = true
    setIsRunning(false)
  }

  // 手动应用已选/合格节点到 AI 分组（只有全部通过才可以加入）
  const handleApplyQualified = async () => {
    const qualified = testList
      .filter((item) => item.aiResult?.qualified)
      .map((item) => item.nodeName)

    if (qualified.length === 0) {
      showNotice.error('当前无全部通过的节点可加入')
      return
    }

    try {
      await aiGroupService.saveAiNodes(qualified)
      await enhanceProfiles()
      onRefresh?.()
      showNotice.success(
        `已将全部通过的 ${qualified.length} 个节点加入 AI 分组`,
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
    (item) => item.aiResult?.qualified,
  ).length
  const partialCount = testList.filter(
    (item) => item.aiResult?.statusText === '部分通过',
  ).length
  const allFailedCount = testList.filter(
    (item) => item.aiResult?.statusText === '全部不通过',
  ).length
  const progressPercent =
    testList.length > 0 ? (completedCount / testList.length) * 100 : 0

  return (
    <>
      <Stack
        direction="row"
        spacing={0.75}
        sx={{ ml: 1, alignItems: 'center' }}
      >
        <Button
          size="small"
          variant="contained"
          color="primary"
          onClick={handleOpenAiTest}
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
          color="inherit"
          onClick={handleOpenIpPureTest}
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
          测 IPPure
        </Button>
      </Stack>

      <Dialog
        open={openModal}
        onClose={isRunning ? undefined : () => setOpenModal(false)}
        maxWidth="sm"
        fullWidth
        slotProps={{
          paper: {
            sx: { borderRadius: 2, p: 1 },
          },
        }}
      >
        <DialogTitle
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
              {modalMode === 'ai' ? 'AI 专用节点测试' : 'IPPure 风险检测'}
            </Typography>
          </Box>
          <IconButton
            size="small"
            disabled={isRunning}
            onClick={() => setOpenModal(false)}
          >
            <CloseRounded />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers sx={{ pt: 1.5 }}>
          {modalMode === 'ai' ? (
            <Alert severity="info" sx={{ mb: 1.5, fontSize: '12.5px' }}>
              测试节点对所选常用 AI 编程网站的解锁支持。
              <b>
                只有所选网站「全部通过」的节点，才会一起测试 IPPure
                风险评级并加入【AI分组】
              </b>
              。
            </Alert>
          ) : (
            <Alert severity="info" sx={{ mb: 1.5, fontSize: '12.5px' }}>
              通过 <b>IPPure</b> 检测 <b>AI分组下节点</b> 的风险系数与出口 IP。
            </Alert>
          )}

          {/* AI 工具网站卡片选择区域（对齐设计图） */}
          {modalMode === 'ai' && (
            <Box
              sx={{
                mb: 2,
                p: 1.5,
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
              }}
            >
              {/* 头部标题与说明 */}
              <Box sx={{ mb: 1 }}>
                <Typography
                  variant="subtitle1"
                  sx={{ fontWeight: 700, fontSize: '15px' }}
                >
                  AI 工具网站
                </Typography>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                    fontSize: '11.5px',
                    display: 'block',
                  }}
                >
                  勾选后在 AI 专线筛选中批量测试这些网站并自动分流
                </Typography>
              </Box>

              {/* 顶部操作按钮行：全选、清空、恢复默认、已选 X/10 */}
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  mb: 1.25,
                }}
              >
                <Stack direction="row" spacing={0.75}>
                  <Button
                    size="small"
                    variant="outlined"
                    color="inherit"
                    disabled={isRunning}
                    onClick={handleSelectAllSites}
                    sx={{
                      fontSize: '11.5px',
                      borderRadius: 4,
                      px: 1.25,
                      py: 0.1,
                      minWidth: 0,
                      height: 24,
                      textTransform: 'none',
                    }}
                  >
                    全选
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="inherit"
                    disabled={isRunning}
                    onClick={handleClearSites}
                    sx={{
                      fontSize: '11.5px',
                      borderRadius: 4,
                      px: 1.25,
                      py: 0.1,
                      minWidth: 0,
                      height: 24,
                      textTransform: 'none',
                    }}
                  >
                    清空
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    disabled={isRunning}
                    onClick={handleResetDefaultSites}
                    sx={{
                      fontSize: '11.5px',
                      borderRadius: 4,
                      px: 1.25,
                      py: 0.1,
                      minWidth: 0,
                      height: 24,
                      textTransform: 'none',
                      boxShadow: 'none',
                      bgcolor: alpha(theme.palette.primary.main, 0.15),
                      color: 'primary.main',
                      fontWeight: 600,
                      '&:hover': {
                        bgcolor: alpha(theme.palette.primary.main, 0.25),
                        boxShadow: 'none',
                      },
                    }}
                  >
                    恢复默认
                  </Button>
                </Stack>

                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                    fontWeight: 600,
                    fontSize: '12px',
                  }}
                >
                  已选 {selectedSites.length}/{AVAILABLE_AI_SITES.length}
                </Typography>
              </Box>

              {/* 10 个网站卡片列表（网格排布，可滚动） */}
              <Box
                sx={{
                  maxHeight: 200,
                  overflowY: 'auto',
                  pr: 0.5,
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                  gap: 0.75,
                }}
              >
                {AVAILABLE_AI_SITES.map((site) => {
                  const checked = selectedSites.includes(site.id)
                  return (
                    <Box
                      key={site.id}
                      onClick={() => handleToggleSite(site.id)}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        px: 1.25,
                        py: 0.75,
                        borderRadius: 2,
                        border: '1px solid',
                        borderColor: checked
                          ? alpha(theme.palette.primary.main, 0.35)
                          : (t) =>
                              t.palette.mode === 'dark'
                                ? 'rgba(255, 255, 255, 0.08)'
                                : 'rgba(0, 0, 0, 0.06)',
                        bgcolor: checked
                          ? alpha(theme.palette.primary.main, 0.05)
                          : (t) =>
                              t.palette.mode === 'dark'
                                ? 'rgba(255, 255, 255, 0.02)'
                                : '#ffffff',
                        cursor: isRunning ? 'not-allowed' : 'pointer',
                        transition: 'all 0.15s ease',
                        '&:hover': {
                          bgcolor: checked
                            ? alpha(theme.palette.primary.main, 0.09)
                            : alpha(theme.palette.primary.main, 0.03),
                        },
                      }}
                    >
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                          minWidth: 0,
                        }}
                      >
                        {checked ? (
                          <CheckCircleRounded
                            sx={{
                              color: 'primary.main',
                              fontSize: 18,
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <RadioButtonUncheckedRounded
                            sx={{
                              color: 'text.disabled',
                              fontSize: 18,
                              flexShrink: 0,
                            }}
                          />
                        )}

                        <Box sx={{ minWidth: 0 }}>
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 0.5,
                              flexWrap: 'nowrap',
                            }}
                          >
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: 600,
                                fontSize: '12px',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {site.name}
                            </Typography>
                            <Chip
                              size="small"
                              label={site.domain}
                              sx={{
                                height: 16,
                                fontSize: '9px',
                                bgcolor: alpha(
                                  theme.palette.text.primary,
                                  0.06,
                                ),
                                color: 'text.secondary',
                                px: 0.25,
                              }}
                            />
                          </Box>
                          <Typography
                            variant="caption"
                            sx={{
                              fontSize: '10px',
                              color: 'text.secondary',
                              display: 'block',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {site.desc}
                          </Typography>
                        </Box>
                      </Box>

                      <Switch
                        size="small"
                        checked={checked}
                        disabled={isRunning}
                        sx={{
                          pointerEvents: 'none',
                          ml: 0.5,
                          flexShrink: 0,
                          transform: 'scale(0.75)',
                        }}
                      />
                    </Box>
                  )
                })}
              </Box>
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
                <Box sx={{ display: 'flex', gap: 1.5 }}>
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 600, color: 'success.main' }}
                  >
                    全部通过: {allPassedCount}
                  </Typography>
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
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 500, fontSize: '13px' }}
                      >
                        {item.nodeName}
                      </Typography>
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
                            {item.aiResult.qualified && item.ippureResult ? (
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
                                  出口 IP: {item.ippureResult.ip || '-'}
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
                      ) : item.ippureResult ? (
                        <Box
                          sx={{
                            display: 'flex',
                            gap: 1,
                            mt: 0.25,
                            fontSize: '11px',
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
                          <span>出口 IP: {item.ippureResult.ip}</span>
                          {item.ippureResult.isResidential && (
                            <span style={{ color: '#4caf50' }}>
                              原生住宅 IP
                            </span>
                          )}
                        </Box>
                      ) : null
                    }
                  />

                  {/* 状态徽章：显示 全部通过 / 部分通过 / 全部不通过 */}
                  {item.status === 'testing' && (
                    <CircularProgress size={16} thickness={5} sx={{ mr: 1 }} />
                  )}
                  {item.status === 'done' && modalMode === 'ai' && (
                    <Chip
                      size="small"
                      label={
                        item.aiResult?.statusText ||
                        (item.aiResult?.qualified ? '全部通过' : '全部不通过')
                      }
                      sx={{
                        height: 22,
                        fontSize: '11px',
                        fontWeight: 600,
                        bgcolor:
                          item.aiResult?.statusText === '全部通过' ||
                          (!item.aiResult?.statusText &&
                            item.aiResult?.qualified)
                            ? 'rgba(46, 125, 50, 0.15)'
                            : item.aiResult?.statusText === '部分通过'
                              ? 'rgba(237, 108, 2, 0.15)'
                              : 'rgba(211, 47, 47, 0.15)',
                        color:
                          item.aiResult?.statusText === '全部通过' ||
                          (!item.aiResult?.statusText &&
                            item.aiResult?.qualified)
                            ? '#2e7d32'
                            : item.aiResult?.statusText === '部分通过'
                              ? '#ed6c02'
                              : '#d32f2f',
                        border: `1px solid ${
                          item.aiResult?.statusText === '全部通过' ||
                          (
                            !item.aiResult?.statusText &&
                              item.aiResult?.qualified
                          )
                            ? alpha('#2e7d32', 0.4)
                            : item.aiResult?.statusText === '部分通过'
                              ? alpha('#ed6c02', 0.4)
                              : alpha('#d32f2f', 0.4)
                        }`,
                      }}
                    />
                  )}
                  {item.status === 'done' && modalMode === 'ippure' && (
                    <Chip
                      size="small"
                      label={rating.text}
                      sx={{
                        height: 22,
                        fontSize: '11px',
                        fontWeight: 600,
                        bgcolor: rating.bgColor,
                        color: rating.color,
                        border: `1px solid ${alpha(rating.color, 0.3)}`,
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

        <DialogActions sx={{ p: 1.5, justifyContent: 'space-between' }}>
          <Box>
            {modalMode === 'ai' && allPassedCount > 0 && !isRunning && (
              <Button
                variant="contained"
                color="success"
                size="small"
                onClick={handleApplyQualified}
                sx={{ textTransform: 'none' }}
              >
                将全部通过的节点加入 AI分组 ({allPassedCount})
              </Button>
            )}
          </Box>

          <Stack direction="row" spacing={1}>
            {isRunning ? (
              <Button
                variant="outlined"
                color="error"
                size="small"
                onClick={stopTesting}
                startIcon={<StopRounded />}
              >
                停止测试
              </Button>
            ) : (
              <Button
                variant="contained"
                color="primary"
                size="small"
                onClick={startTesting}
                startIcon={<PlayArrowRounded />}
              >
                {completedCount > 0 ? '重新开始' : '开始测试'}
              </Button>
            )}
            <Button
              variant="outlined"
              color="inherit"
              size="small"
              disabled={isRunning}
              onClick={() => setOpenModal(false)}
            >
              关闭
            </Button>
          </Stack>
        </DialogActions>
      </Dialog>
    </>
  )
}
