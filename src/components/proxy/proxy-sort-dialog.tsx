import {
  ArrowDownwardRounded,
  ArrowUpwardRounded,
  BoltRounded,
  CloseRounded,
  DescriptionRounded,
  DragHandleRounded,
  FormatListBulletedRounded,
  RestartAltRounded,
  SecurityRounded,
} from '@mui/icons-material'
import {
  alpha,
  Box,
  Button,
  Dialog,
  DialogContent,
  IconButton,
  Popover,
  Stack,
  Typography,
  useTheme,
} from '@mui/material'
import { useEffect, useState } from 'react'

import {
  ALL_SORT_RULES,
  type SortRuleId,
  sortRulesService,
} from '@/services/sort-rules-service'

interface Props {
  groupName?: string
  open: boolean
  anchorEl?: HTMLElement | null
  onClose: () => void
  useDialog?: boolean
}

export const ProxySortDialog = ({
  groupName,
  open,
  anchorEl,
  onClose,
  useDialog = false,
}: Props) => {
  const theme = useTheme()
  const [rules, setRules] = useState<SortRuleId[]>(() =>
    sortRulesService.getSortRules(groupName),
  )
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  useEffect(() => {
    return sortRulesService.subscribe(() => {
      setRules(sortRulesService.getSortRules(groupName))
    })
  }, [groupName])

  const handleMoveUp = (index: number) => {
    if (index > 0) {
      sortRulesService.moveRule(groupName, index, index - 1)
    }
  }

  const handleMoveDown = (index: number) => {
    if (index < rules.length - 1) {
      sortRulesService.moveRule(groupName, index, index + 1)
    }
  }

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', `${index}`)
  }

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragOverIndex !== index) {
      setDragOverIndex(index)
    }
  }

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault()
    if (draggedIndex !== null && draggedIndex !== targetIndex) {
      sortRulesService.moveRule(groupName, draggedIndex, targetIndex)
    }
    setDraggedIndex(null)
    setDragOverIndex(null)
  }

  const handleDragEnd = () => {
    setDraggedIndex(null)
    setDragOverIndex(null)
  }

  const handleReset = () => {
    sortRulesService.resetSortRules(groupName)
  }

  const handleClose = () => {
    sortRulesService.applySort()
    onClose()
  }

  const renderIcon = (iconName: string) => {
    const iconSx = { color: 'primary.main', fontSize: 24 }
    switch (iconName) {
      case 'ippure':
        return <SecurityRounded sx={iconSx} />
      case 'delay':
        return <BoltRounded sx={iconSx} />
      case 'name':
        return <DescriptionRounded sx={iconSx} />
      case 'default':
        return <FormatListBulletedRounded sx={iconSx} />
      default:
        return <FormatListBulletedRounded sx={iconSx} />
    }
  }

  const content = (
    <Box
      sx={{ width: 380, maxWidth: '100%', p: 0.5 }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* 标题与副标题 */}
      <Box
        sx={{
          px: 2,
          pt: 1.5,
          pb: 1,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
        }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Box>
          <Typography variant="h6" sx={{ fontWeight: 700, fontSize: '18px' }}>
            排列方式{groupName ? ` · ${groupName}` : ''}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              fontSize: '12px',
              mt: 0.25,
              display: 'block',
            }}
          >
            {groupName
              ? `针对【${groupName}】独立生效，可拖拽或点击箭头调整优先级`
              : '多级规则级联生效，可长按拖拽或点击箭头调整优先级'}
          </Typography>
        </Box>
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation()
            handleClose()
          }}
          onMouseDown={(e) => e.stopPropagation()}
          sx={{ mt: -0.5, mr: -1 }}
        >
          <CloseRounded fontSize="small" />
        </IconButton>
      </Box>

      {/* 规则项列表 */}
      <Stack spacing={1} sx={{ px: 2, py: 1 }}>
        {rules.map((ruleId, index) => {
          const item = ALL_SORT_RULES[ruleId]
          if (!item) return null
          const isTop = index === 0
          const isDragging = draggedIndex === index
          const isOver = dragOverIndex === index && draggedIndex !== index

          return (
            <Box
              key={ruleId}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDrop={(e) => handleDrop(e, index)}
              onDragEnd={handleDragEnd}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                p: 1.25,
                borderRadius: 2,
                bgcolor: (t) =>
                  isOver
                    ? alpha(t.palette.primary.main, 0.08)
                    : t.palette.mode === 'dark'
                      ? 'rgba(255, 255, 255, 0.04)'
                      : 'rgba(0, 0, 0, 0.02)',
                border: '1px solid',
                borderColor: (t) =>
                  isDragging || isOver
                    ? t.palette.primary.main
                    : t.palette.mode === 'dark'
                      ? 'rgba(255, 255, 255, 0.08)'
                      : 'rgba(0, 0, 0, 0.06)',
                boxShadow: isOver
                  ? (t) => `0 0 0 2px ${alpha(t.palette.primary.main, 0.3)}`
                  : 'none',
                opacity: isDragging ? 0.5 : 1,
                cursor: 'grab',
                userSelect: 'none',
                transition: 'all 0.15s ease',
                '&:hover': {
                  bgcolor: (t) =>
                    t.palette.mode === 'dark'
                      ? 'rgba(255, 255, 255, 0.07)'
                      : 'rgba(0, 0, 0, 0.04)',
                },
              }}
            >
              {/* 左侧：序号与图标与文本 */}
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                  minWidth: 0,
                }}
              >
                {/* 序号徽章：第1位实心蓝色高亮，其他位浅灰底 */}
                <Box
                  sx={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: isTop
                      ? 'primary.main'
                      : alpha(theme.palette.text.primary, 0.08),
                    color: isTop ? '#ffffff' : 'text.primary',
                    fontWeight: 700,
                    fontSize: '13px',
                    flexShrink: 0,
                  }}
                >
                  {index + 1}
                </Box>

                {/* 规则图标 */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {renderIcon(item.icon)}
                </Box>

                {/* 规则名称与描述 */}
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{
                      fontWeight: 600,
                      fontSize: '14px',
                      color: 'text.primary',
                    }}
                  >
                    {item.title}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      fontSize: '11px',
                      color: 'text.secondary',
                      display: 'block',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.subtitle}
                  </Typography>
                </Box>
              </Box>

              {/* 右侧：上移、下移与拖拽手柄 */}
              <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0 }}>
                <IconButton
                  size="small"
                  disabled={index === 0}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleMoveUp(index)
                  }}
                  sx={{
                    opacity: index === 0 ? 0.25 : 0.8,
                    p: 0.5,
                    '&:hover': { opacity: 1 },
                  }}
                >
                  <ArrowUpwardRounded fontSize="small" />
                </IconButton>

                <IconButton
                  size="small"
                  disabled={index === rules.length - 1}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleMoveDown(index)
                  }}
                  sx={{
                    opacity: index === rules.length - 1 ? 0.25 : 0.8,
                    p: 0.5,
                    '&:hover': { opacity: 1 },
                  }}
                >
                  <ArrowDownwardRounded fontSize="small" />
                </IconButton>

                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    px: 0.5,
                    color: 'text.secondary',
                    cursor: 'grab',
                  }}
                >
                  <DragHandleRounded fontSize="small" />
                </Box>
              </Stack>
            </Box>
          )
        })}
      </Stack>

      {/* 底部操作 */}
      <Box
        sx={{
          px: 2,
          py: 1.25,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Button
          size="small"
          variant="text"
          color="inherit"
          onClick={(e) => {
            e.stopPropagation()
            handleReset()
          }}
          onMouseDown={(e) => e.stopPropagation()}
          startIcon={<RestartAltRounded fontSize="small" />}
          sx={{ fontSize: '12px', textTransform: 'none' }}
        >
          恢复默认
        </Button>
        <Button
          size="small"
          variant="contained"
          color="primary"
          onClick={(e) => {
            e.stopPropagation()
            handleClose()
          }}
          onMouseDown={(e) => e.stopPropagation()}
          sx={{ fontSize: '12px', textTransform: 'none', px: 2 }}
        >
          完成
        </Button>
      </Box>
    </Box>
  )

  if (useDialog || !anchorEl) {
    return (
      <Dialog
        open={open}
        onClose={handleClose}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        slotProps={{
          paper: {
            onClick: (e: React.MouseEvent) => e.stopPropagation(),
            onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
            sx: { borderRadius: 3, p: 0.5 },
          },
        }}
      >
        <DialogContent
          sx={{ p: 0 }}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {content}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={handleClose}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'right',
      }}
      transformOrigin={{
        vertical: 'top',
        horizontal: 'right',
      }}
      slotProps={{
        paper: {
          onClick: (e: React.MouseEvent) => e.stopPropagation(),
          onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
          sx: {
            borderRadius: 3,
            boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
            overflow: 'hidden',
          },
        },
      }}
    >
      {content}
    </Popover>
  )
}
