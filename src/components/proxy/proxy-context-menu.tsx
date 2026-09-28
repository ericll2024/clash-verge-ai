/* eslint-disable @eslint-react/set-state-in-effect -- Track the active node and service updates. */
import {
  AddCircleOutlineRounded,
  ContentCopyRounded,
  PlaylistRemoveRounded,
  SpeedRounded,
} from '@mui/icons-material'
import {
  Divider,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'

import { aiGroupService } from '@/services/ai-group-service'
import { showNotice } from '@/services/notice-service'

export interface ProxyContextMenuProps {
  nodeName: string
  open: boolean
  position?: { top: number; left: number }
  onClose: () => void
  onDelay?: () => void | Promise<void>
}

export const ProxyContextMenu = ({
  nodeName,
  open,
  position,
  onClose,
  onDelay,
}: ProxyContextMenuProps) => {
  const [inAiGroup, setInAiGroup] = useState(() =>
    aiGroupService.isInAiGroup(nodeName),
  )

  useEffect(() => {
    setInAiGroup(aiGroupService.isInAiGroup(nodeName))
    const unsub = aiGroupService.subscribe(() => {
      setInAiGroup(aiGroupService.isInAiGroup(nodeName))
    })
    return unsub
  }, [nodeName])

  const handleToggleAiGroup = async (e: React.MouseEvent) => {
    e.stopPropagation()
    onClose()
    if (inAiGroup) {
      await aiGroupService.removeManualNode(nodeName)
    } else {
      await aiGroupService.addManualNode(nodeName)
    }
  }

  const handleCopyName = (e: React.MouseEvent) => {
    e.stopPropagation()
    onClose()
    void navigator.clipboard.writeText(nodeName)
    showNotice.success('已复制节点名称')
  }

  const handleSpeedTest = (e: React.MouseEvent) => {
    e.stopPropagation()
    onClose()
    void onDelay?.()
  }

  return (
    <Menu
      open={open}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={position}
      slotProps={{
        paper: {
          sx: {
            minWidth: 160,
            borderRadius: 2,
            boxShadow: (theme) =>
              theme.palette.mode === 'dark'
                ? '0 8px 24px rgba(0,0,0,0.5)'
                : '0 8px 24px rgba(0,0,0,0.12)',
          },
        },
        list: {
          sx: { py: 0.5 },
        },
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <MenuItem onClick={handleToggleAiGroup} dense>
        <ListItemIcon sx={{ minWidth: 32 }}>
          {inAiGroup ? (
            <PlaylistRemoveRounded fontSize="small" color="error" />
          ) : (
            <AddCircleOutlineRounded fontSize="small" color="primary" />
          )}
        </ListItemIcon>
        <ListItemText
          primary={
            <Typography
              sx={{
                fontSize: '13px',
                fontWeight: 500,
                color: inAiGroup ? 'error.main' : 'text.primary',
              }}
            >
              {inAiGroup ? '从 AI 分组移除' : '手动加入 AI 分组'}
            </Typography>
          }
        />
      </MenuItem>

      <Divider sx={{ my: 0.5 }} />

      {onDelay && (
        <MenuItem onClick={handleSpeedTest} dense>
          <ListItemIcon sx={{ minWidth: 32 }}>
            <SpeedRounded fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary={<Typography sx={{ fontSize: '13px' }}>测速</Typography>}
          />
        </MenuItem>
      )}

      <MenuItem onClick={handleCopyName} dense>
        <ListItemIcon sx={{ minWidth: 32 }}>
          <ContentCopyRounded fontSize="small" />
        </ListItemIcon>
        <ListItemText
          primary={
            <Typography sx={{ fontSize: '13px' }}>复制节点名称</Typography>
          }
        />
      </MenuItem>
    </Menu>
  )
}
