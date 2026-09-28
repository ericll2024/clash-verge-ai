/* eslint-disable @eslint-react/set-state-in-effect -- Refresh the modal snapshot when it opens. */
import {
  CheckCircleOutlineRounded,
  CloseRounded,
  FilterListRounded,
  PlaylistAddCheckRounded,
  SearchRounded,
  SecurityRounded,
} from '@mui/icons-material'
import {
  alpha,
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Typography,
  useTheme,
} from '@mui/material'
import { useEffect, useMemo, useState } from 'react'

import { aiGroupService } from '@/services/ai-group-service'
import delayManager from '@/services/delay'
import { showNotice } from '@/services/notice-service'

interface Props {
  open: boolean
  onClose: () => void
  allCandidateNodes: string[]
  onSuccess?: () => void
}

type FilterTab = 'all' | 'in_group' | 'not_in_group' | 'manual'

export const AiManualNodesDialog = ({
  open,
  onClose,
  allCandidateNodes,
  onSuccess,
}: Props) => {
  const theme = useTheme()

  const [search, setSearch] = useState('')
  const [filterTab, setFilterTab] = useState<FilterTab>('all')
  const [selectedNodes, setSelectedNodes] = useState<Set<string>>(
    () => new Set(),
  )
  const [manualNodes, setManualNodes] = useState<Set<string>>(() => new Set())
  const [isSaving, setIsSaving] = useState(false)

  // 弹窗打开时，拉取当前 AI 分组的节点状态
  useEffect(() => {
    if (open) {
      const currentAiNodes = new Set(aiGroupService.getAiNodes())
      const currentManualNodes = new Set(aiGroupService.getManualNodes())
      setSelectedNodes(currentAiNodes)
      setManualNodes(currentManualNodes)
      setSearch('')
      setFilterTab('all')
    }
  }, [open])

  // 统一的节点过滤与搜索
  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allCandidateNodes.filter((nodeName) => {
      // 1. 标签状态过滤
      const inGroup = selectedNodes.has(nodeName)
      const isManual = manualNodes.has(nodeName)

      if (filterTab === 'in_group' && !inGroup) return false
      if (filterTab === 'not_in_group' && inGroup) return false
      if (filterTab === 'manual' && !isManual) return false

      // 2. 搜索词匹配
      if (!q) return true
      return nodeName.toLowerCase().includes(q)
    })
  }, [allCandidateNodes, search, filterTab, selectedNodes, manualNodes])

  // 统计数值
  const stats = useMemo(() => {
    let inGroupCount = 0
    let manualCount = 0
    allCandidateNodes.forEach((name) => {
      if (selectedNodes.has(name)) inGroupCount++
      if (manualNodes.has(name)) manualCount++
    })
    return {
      total: allCandidateNodes.length,
      inGroup: inGroupCount,
      notInGroup: allCandidateNodes.length - inGroupCount,
      manual: manualCount,
    }
  }, [allCandidateNodes, selectedNodes, manualNodes])

  // 单选/反选某节点
  const handleToggleNode = (nodeName: string) => {
    const newSelected = new Set(selectedNodes)
    const newManual = new Set(manualNodes)

    if (newSelected.has(nodeName)) {
      newSelected.delete(nodeName)
      newManual.delete(nodeName)
    } else {
      newSelected.add(nodeName)
      // 用户手动勾选上的，一律归入手动保护集合
      newManual.add(nodeName)
    }

    setSelectedNodes(newSelected)
    setManualNodes(newManual)
  }

  // 全选当前筛选结果
  const handleSelectAllFiltered = () => {
    const newSelected = new Set(selectedNodes)
    const newManual = new Set(manualNodes)
    filteredNodes.forEach((n) => {
      newSelected.add(n)
      newManual.add(n)
    })
    setSelectedNodes(newSelected)
    setManualNodes(newManual)
  }

  // 反选当前筛选结果
  const handleInvertFiltered = () => {
    const newSelected = new Set(selectedNodes)
    const newManual = new Set(manualNodes)
    filteredNodes.forEach((n) => {
      if (newSelected.has(n)) {
        newSelected.delete(n)
        newManual.delete(n)
      } else {
        newSelected.add(n)
        newManual.add(n)
      }
    })
    setSelectedNodes(newSelected)
    setManualNodes(newManual)
  }

  // 清空当前筛选结果的选择
  const handleDeselectAllFiltered = () => {
    const newSelected = new Set(selectedNodes)
    const newManual = new Set(manualNodes)
    filteredNodes.forEach((n) => {
      newSelected.delete(n)
      newManual.delete(n)
    })
    setSelectedNodes(newSelected)
    setManualNodes(newManual)
  }

  // 保存并应用
  const handleSave = async () => {
    if (isSaving) return
    try {
      setIsSaving(true)
      const allSelected = Array.from(selectedNodes)
      const finalManual = Array.from(manualNodes).filter((n) =>
        selectedNodes.has(n),
      )

      await aiGroupService.saveManualAiNodes(allSelected, finalManual)
      showNotice.success(
        `已成功更新 AI 分组：当前共有 ${allSelected.length} 个节点（其中包含 ${finalManual.length} 个手动添加节点）`,
      )
      onSuccess?.()
      onClose()
    } catch (err: any) {
      showNotice.error('保存 AI 分组节点失败', err)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={isSaving ? undefined : onClose}
      maxWidth="md"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            borderRadius: 2.5,
            p: 1,
            maxHeight: '88vh',
            display: 'flex',
            flexDirection: 'column',
          },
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
          <PlaylistAddCheckRounded color="primary" sx={{ fontSize: 24 }} />
          <Typography variant="h6" sx={{ fontWeight: 600, fontSize: '17px' }}>
            手动管理 AI 分组节点
          </Typography>
        </Box>
        <IconButton size="small" onClick={onClose} disabled={isSaving}>
          <CloseRounded />
        </IconButton>
      </DialogTitle>

      <DialogContent
        dividers
        sx={{
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
          overflow: 'hidden',
        }}
      >
        <Alert severity="info" sx={{ fontSize: '12.5px', py: 0.5 }}>
          在此处勾选的节点将<b>绕过测试直接加入【AI分组】</b>
          。已手动加入的节点会自动受到保护，在后续执行 AI 测试或定时自动刷新时
          <b>不会被覆盖清除</b>。
        </Alert>

        {/* 搜索框与快捷筛选标签 */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <TextField
            size="small"
            fullWidth
            placeholder="搜索节点名称、地区（如 香港、日本、新加坡、专线、BGP 等）..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRounded fontSize="small" color="action" />
                  </InputAdornment>
                ),
                endAdornment: search ? (
                  <InputAdornment position="end">
                    <IconButton size="small" onClick={() => setSearch('')}>
                      <CloseRounded fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              },
            }}
          />

          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 1,
            }}
          >
            {/* 分类筛选 Chips */}
            <Stack
              direction="row"
              spacing={0.75}
              sx={{ flexWrap: 'wrap' }}
              useFlexGap
            >
              <Chip
                size="small"
                label={`全部 (${stats.total})`}
                color={filterTab === 'all' ? 'primary' : 'default'}
                variant={filterTab === 'all' ? 'filled' : 'outlined'}
                onClick={() => setFilterTab('all')}
                clickable
                sx={{ fontSize: '11.5px', height: 26 }}
              />
              <Chip
                size="small"
                label={`已在 AI 分组 (${stats.inGroup})`}
                color={filterTab === 'in_group' ? 'primary' : 'default'}
                variant={filterTab === 'in_group' ? 'filled' : 'outlined'}
                onClick={() => setFilterTab('in_group')}
                clickable
                sx={{ fontSize: '11.5px', height: 26 }}
              />
              <Chip
                size="small"
                label={`未加入 (${stats.notInGroup})`}
                color={filterTab === 'not_in_group' ? 'primary' : 'default'}
                variant={filterTab === 'not_in_group' ? 'filled' : 'outlined'}
                onClick={() => setFilterTab('not_in_group')}
                clickable
                sx={{ fontSize: '11.5px', height: 26 }}
              />
              <Chip
                size="small"
                label={`手动添加 (${stats.manual})`}
                color={filterTab === 'manual' ? 'primary' : 'default'}
                variant={filterTab === 'manual' ? 'filled' : 'outlined'}
                onClick={() => setFilterTab('manual')}
                clickable
                sx={{ fontSize: '11.5px', height: 26 }}
              />
            </Stack>

            {/* 批量操作快捷按钮 */}
            <Stack direction="row" spacing={0.75}>
              <Button
                size="small"
                variant="text"
                onClick={handleSelectAllFiltered}
                sx={{ fontSize: '11.5px', py: 0.25, px: 0.75, minWidth: 0 }}
              >
                全选筛选
              </Button>
              <Button
                size="small"
                variant="text"
                onClick={handleInvertFiltered}
                sx={{ fontSize: '11.5px', py: 0.25, px: 0.75, minWidth: 0 }}
              >
                反选
              </Button>
              <Button
                size="small"
                variant="text"
                color="inherit"
                onClick={handleDeselectAllFiltered}
                sx={{ fontSize: '11.5px', py: 0.25, px: 0.75, minWidth: 0 }}
              >
                清空筛选
              </Button>
            </Stack>
          </Box>
        </Box>

        {/* 节点列表 */}
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            border: (t) =>
              `1px solid ${
                t.palette.mode === 'dark'
                  ? 'rgba(255, 255, 255, 0.1)'
                  : 'rgba(0, 0, 0, 0.08)'
              }`,
            borderRadius: 2,
            minHeight: 280,
            maxHeight: 380,
          }}
        >
          {filteredNodes.length === 0 ? (
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                height: 240,
                color: 'text.secondary',
                gap: 1,
              }}
            >
              <FilterListRounded sx={{ fontSize: 36, opacity: 0.4 }} />
              <Typography variant="body2">
                没有找到符合筛选条件的节点
              </Typography>
            </Box>
          ) : (
            <List dense disablePadding>
              {filteredNodes.map((nodeName) => {
                const isSelected = selectedNodes.has(nodeName)
                const isManual = manualNodes.has(nodeName)
                const delay =
                  aiGroupService.getCachedDelay(nodeName) ??
                  delayManager.getDelay(nodeName, 'AI分组')
                const ipPure = aiGroupService.getCachedIpPure(nodeName)

                return (
                  <ListItem
                    key={nodeName}
                    disablePadding
                    sx={{
                      borderBottom: (t) =>
                        `1px solid ${
                          t.palette.mode === 'dark'
                            ? 'rgba(255, 255, 255, 0.04)'
                            : 'rgba(0, 0, 0, 0.04)'
                        }`,
                      bgcolor: isSelected
                        ? alpha(theme.palette.primary.main, 0.06)
                        : 'transparent',
                      '&:hover': {
                        bgcolor: alpha(theme.palette.primary.main, 0.1),
                      },
                    }}
                  >
                    <ListItemButton
                      onClick={() => handleToggleNode(nodeName)}
                      dense
                      sx={{ py: 0.75 }}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <Checkbox
                          edge="start"
                          checked={isSelected}
                          tabIndex={-1}
                          disableRipple
                          size="small"
                        />
                      </ListItemIcon>

                      <ListItemText
                        primary={
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 1,
                            }}
                          >
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: isSelected ? 600 : 400,
                                fontSize: '13px',
                                color: isSelected
                                  ? 'primary.main'
                                  : 'text.primary',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {nodeName}
                            </Typography>

                            {/* 状态指示 Chips */}
                            <Stack
                              direction="row"
                              spacing={0.5}
                              sx={{ alignItems: 'center', flexShrink: 0 }}
                            >
                              {isSelected && (
                                <Chip
                                  size="small"
                                  label={isManual ? '手动加入' : '测试合格'}
                                  color={isManual ? 'primary' : 'success'}
                                  variant="outlined"
                                  sx={{
                                    height: 20,
                                    fontSize: '10.5px',
                                    fontWeight: 600,
                                  }}
                                />
                              )}

                              {delay > 0 && (
                                <Chip
                                  size="small"
                                  label={`${delay}ms`}
                                  sx={{
                                    height: 20,
                                    fontSize: '10.5px',
                                    fontWeight: 600,
                                    bgcolor: alpha(
                                      theme.palette.success.main,
                                      0.12,
                                    ),
                                    color: 'success.main',
                                  }}
                                />
                              )}

                              {ipPure?.pureScore !== undefined && (
                                <Chip
                                  size="small"
                                  icon={
                                    <SecurityRounded
                                      sx={{ fontSize: '12px !important' }}
                                    />
                                  }
                                  label={`纯净度 ${ipPure.pureScore}%`}
                                  sx={{
                                    height: 20,
                                    fontSize: '10.5px',
                                    fontWeight: 600,
                                    bgcolor: alpha(
                                      theme.palette.info.main,
                                      0.12,
                                    ),
                                    color: 'info.main',
                                  }}
                                />
                              )}
                            </Stack>
                          </Box>
                        }
                      />
                    </ListItemButton>
                  </ListItem>
                )
              })}
            </List>
          )}
        </Box>
      </DialogContent>

      <DialogActions
        sx={{
          px: 2,
          py: 1.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Typography variant="caption" color="text.secondary">
          当前选中: <b>{selectedNodes.size}</b> 个节点
          {stats.manual > 0 && `（其中手动保护 ${stats.manual} 个）`}
        </Typography>

        <Stack direction="row" spacing={1}>
          <Button
            size="small"
            variant="outlined"
            onClick={onClose}
            disabled={isSaving}
            sx={{ borderRadius: 1.5, textTransform: 'none' }}
          >
            取消
          </Button>

          <Button
            size="small"
            variant="contained"
            color="primary"
            onClick={handleSave}
            disabled={isSaving}
            startIcon={
              isSaving ? (
                <CircularProgress size={14} color="inherit" />
              ) : (
                <CheckCircleOutlineRounded fontSize="small" />
              )
            }
            sx={{
              borderRadius: 1.5,
              textTransform: 'none',
              fontWeight: 600,
              px: 2,
            }}
          >
            {isSaving ? '保存中...' : '保存并立即应用'}
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  )
}
