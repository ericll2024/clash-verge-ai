import {
  AutoAwesomeRounded,
  CloseRounded,
  PlayArrowRounded,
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

export const AIGroupToolbar = ({ group, allMembers, onRefresh }: Props) => {
  const theme = useTheme()
  const { proxyView } = useProxiesData()

  const [openModal, setOpenModal] = useState(false)
  const [modalMode, setModalMode] = useState<'ai' | 'ippure'>('ai')
  const [isRunning, setIsRunning] = useState(false)
  const abortControllerRef = useRef<boolean>(false)

  const [testList, setTestList] = useState<TestItemState[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)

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
          // 1. 先并发测试该节点对 ChatGPT Web 与 Google Gemini 的解锁情况
          const aiRes = await aiGroupService.checkNodeAiUnlock(nodeName)
          updatedList[i].aiResult = aiRes

          // 2. 只有两个服务（ChatGPT 和 Gemini）都通过的合格节点，才去 ippure 一起测试纯净度！
          if (aiRes.gptOk && aiRes.geminiOk) {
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

    // 如果是 AI 测试完成，自动筛选合格节点并同步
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
            `测试完成！已自动将 ${qualified.length} 个合格节点同步到 AI 分组`,
          )
        } catch (e) {
          console.error('自动同步 AI 节点失败:', e)
        }
      } else {
        showNotice.info('测试完成，未发现同时解锁 ChatGPT 与 Gemini 的节点')
      }
    }
  }

  const stopTesting = () => {
    abortControllerRef.current = true
    setIsRunning(false)
  }

  // 手动应用已选/合格节点到 AI 分组
  const handleApplyQualified = async () => {
    const qualified = testList
      .filter((item) => item.aiResult?.qualified)
      .map((item) => item.nodeName)

    if (qualified.length === 0) {
      showNotice.error('当前无合格节点可加入')
      return
    }

    try {
      await aiGroupService.saveAiNodes(qualified)
      await enhanceProfiles()
      onRefresh?.()
      showNotice.success(`已保存 ${qualified.length} 个节点到 AI 分组`)
      setOpenModal(false)
    } catch (err: any) {
      showNotice.error('保存 AI 节点失败', err)
    }
  }

  const completedCount = testList.filter(
    (item) => item.status === 'done' || item.status === 'failed',
  ).length
  const qualifiedCount = testList.filter(
    (item) => item.aiResult?.qualified,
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
          测网络评分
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
              {modalMode === 'ai'
                ? 'AI 专用节点测试 (GPT & Gemini)'
                : 'IPPure 网络节点评分检测'}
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
            <Alert severity="info" sx={{ mb: 2, fontSize: '13px' }}>
              依次测试节点是否解锁 <b>ChatGPT Web</b> 与 <b>Google Gemini</b>。
              <b>只有两项均通过的节点，才会一起测试 IPPure 网络评分</b>，
              并自动加入【AI分组】，规则会自动将 AI 流量路由至该组。
            </Alert>
          ) : (
            <Alert severity="info" sx={{ mb: 2, fontSize: '13px' }}>
              通过 <b>IPPure</b> 检测 <b>AI分组下节点</b> 的网络评分、出口 IP
              与原生住宅/机房属性。
            </Alert>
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
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 600, color: 'success.main' }}
                >
                  合格节点: {qualifiedCount}
                </Typography>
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
                            <Box sx={{ display: 'flex', gap: 1 }}>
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
                                  style={{ color: '#2e7d32', fontWeight: 600 }}
                                >
                                  网络评分:{' '}
                                  {item.ippureResult.pureScore ??
                                    100 - (item.ippureResult.fraudScore ?? 0)}
                                  分
                                </span>
                                <span>
                                  出口 IP: {item.ippureResult.ip || '-'}
                                </span>
                                <span
                                  style={{
                                    color: item.ippureResult.isResidential
                                      ? '#4caf50'
                                      : '#ff9800',
                                  }}
                                >
                                  {item.ippureResult.isResidential
                                    ? '原生住宅 IP'
                                    : '机房数据中心'}
                                </span>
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
                          <span>IP: {item.ippureResult.ip}</span>
                          <span>
                            网络评分:{' '}
                            <b>
                              {item.ippureResult.pureScore ??
                                100 - (item.ippureResult.fraudScore ?? 0)}
                              分
                            </b>
                          </span>
                          <span>
                            欺诈风险:{' '}
                            <b>{item.ippureResult.fraudScore ?? '-'}</b>
                          </span>
                          <span>
                            {item.ippureResult.isResidential
                              ? '原生住宅'
                              : '数据中心'}
                          </span>
                        </Box>
                      ) : null
                    }
                  />

                  {/* 状态徽章 */}
                  {item.status === 'testing' && (
                    <CircularProgress size={16} thickness={5} sx={{ mr: 1 }} />
                  )}
                  {item.status === 'done' && modalMode === 'ai' && (
                    <Chip
                      size="small"
                      label={
                        item.aiResult?.qualified
                          ? item.ippureResult
                            ? `合格 · ${item.ippureResult.pureScore ?? 100 - (item.ippureResult.fraudScore ?? 0)}分`
                            : '合格'
                          : '不合格'
                      }
                      color={item.aiResult?.qualified ? 'success' : 'default'}
                      variant={item.aiResult?.qualified ? 'filled' : 'outlined'}
                      sx={{ height: 22, fontSize: '11px', fontWeight: 600 }}
                    />
                  )}
                  {item.status === 'done' && modalMode === 'ippure' && (
                    <Chip
                      size="small"
                      label={`网络评分 ${rating.score}分`}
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
            {modalMode === 'ai' && qualifiedCount > 0 && !isRunning && (
              <Button
                variant="contained"
                color="success"
                size="small"
                onClick={handleApplyQualified}
              >
                应用 {qualifiedCount} 个节点到 AI 分组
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
