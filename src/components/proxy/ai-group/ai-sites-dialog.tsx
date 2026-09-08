import {
  AddRounded,
  CheckCircleRounded,
  CloseRounded,
  DeleteOutlineRounded,
  LanguageRounded,
} from '@mui/icons-material'
import {
  alpha,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Radio,
  Stack,
  Switch,
  TextField,
  Typography,
  useTheme,
} from '@mui/material'
import { useMemo, useState } from 'react'

import {
  DEFAULT_SELECTED_SITES,
  PRESET_AI_SITES,
  saveCustomSitesToStorage,
  type AISiteOption,
} from './ai-sites-data'

interface Props {
  open: boolean
  onClose: () => void
  selectedSites: string[]
  onChangeSelectedSites: (newSelected: string[]) => void
  customSites: AISiteOption[]
  onChangeCustomSites: (newCustom: AISiteOption[]) => void
}

export const AiSitesDialog = ({
  open,
  onClose,
  selectedSites,
  onChangeSelectedSites,
  customSites,
  onChangeCustomSites,
}: Props) => {
  const theme = useTheme()
  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDomain, setNewDomain] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [formError, setFormError] = useState('')

  const allSites = useMemo<AISiteOption[]>(() => {
    return [...PRESET_AI_SITES, ...customSites]
  }, [customSites])

  const handleToggle = (id: string) => {
    if (selectedSites.includes(id)) {
      onChangeSelectedSites(selectedSites.filter((item) => item !== id))
    } else {
      onChangeSelectedSites([...selectedSites, id])
    }
  }

  const handleSelectAll = () => {
    onChangeSelectedSites(allSites.map((s) => s.id))
  }

  const handleClearAll = () => {
    onChangeSelectedSites([])
  }

  const handleResetDefaults = () => {
    const defaultIds = DEFAULT_SELECTED_SITES.filter((id) =>
      allSites.some((s) => s.id === id),
    )
    onChangeSelectedSites(defaultIds)
  }

  const handleAddCustomSite = () => {
    const trimmedName = newName.trim()
    const trimmedDomain = newDomain.trim().replace(/^https?:\/\//i, '')
    if (!trimmedName) {
      setFormError('请输入网站名称')
      return
    }
    if (!trimmedDomain) {
      setFormError('请输入域名或测试网址')
      return
    }

    const newId = `custom_${Date.now()}`
    const newSite: AISiteOption = {
      id: newId,
      name: trimmedName,
      domain: trimmedDomain,
      desc: newDesc.trim() || '自定义测试目标',
      isCustom: true,
    }

    const updatedCustom = [...customSites, newSite]
    onChangeCustomSites(updatedCustom)
    saveCustomSitesToStorage(updatedCustom)
    onChangeSelectedSites([...selectedSites, newId])

    // Reset form
    setNewName('')
    setNewDomain('')
    setNewDesc('')
    setFormError('')
    setShowAddForm(false)
  }

  const handleDeleteCustomSite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    const updatedCustom = customSites.filter((s) => s.id !== id)
    onChangeCustomSites(updatedCustom)
    saveCustomSitesToStorage(updatedCustom)
    onChangeSelectedSites(selectedSites.filter((sId) => sId !== id))
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      slotProps={{
        paper: {
          onClick: (e: React.MouseEvent) => e.stopPropagation(),
          onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
          sx: {
            borderRadius: 3,
            p: 1,
            maxHeight: '85vh',
          },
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
          px: 2,
          py: 1.5,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <LanguageRounded sx={{ color: 'primary.main', fontSize: 24 }} />
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, fontSize: '18px' }}>
              选择与管理 AI 网站
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              勾选在 AI 专线筛选中批量测试的常用或自定义目标网站
            </Typography>
          </Box>
        </Box>
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <CloseRounded fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        sx={{ px: 2, py: 1 }}
      >
        {/* 操作栏 */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            mb: 1.5,
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Stack direction="row" spacing={0.75}>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              onClick={handleSelectAll}
              sx={{
                fontSize: '12px',
                borderRadius: 4,
                px: 1.5,
                py: 0.25,
                textTransform: 'none',
              }}
            >
              全选
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              onClick={handleClearAll}
              sx={{
                fontSize: '12px',
                borderRadius: 4,
                px: 1.5,
                py: 0.25,
                textTransform: 'none',
              }}
            >
              清空
            </Button>
            <Button
              size="small"
              variant="contained"
              color="primary"
              onClick={handleResetDefaults}
              sx={{
                fontSize: '12px',
                borderRadius: 4,
                px: 1.5,
                py: 0.25,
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

          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography
              variant="caption"
              sx={{ fontWeight: 600, color: 'text.secondary' }}
            >
              已选 {selectedSites.length}/{allSites.length}
            </Typography>
            <Button
              size="small"
              variant={showAddForm ? 'outlined' : 'contained'}
              color="primary"
              onClick={() => {
                setShowAddForm(!showAddForm)
                setFormError('')
              }}
              startIcon={<AddRounded fontSize="small" />}
              sx={{
                borderRadius: 4,
                textTransform: 'none',
                fontSize: '12px',
                px: 1.5,
              }}
            >
              添加自定义网站
            </Button>
          </Stack>
        </Box>

        {/* 添加自定义网站表单（展开区域） */}
        {showAddForm && (
          <Box
            sx={{
              p: 2,
              mb: 2,
              borderRadius: 2,
              bgcolor: (t) =>
                t.palette.mode === 'dark'
                  ? 'rgba(255, 255, 255, 0.05)'
                  : 'rgba(0, 0, 0, 0.03)',
              border: (t) => `1px dashed ${alpha(t.palette.primary.main, 0.4)}`,
            }}
          >
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>
              添加自定义 AI 测试网站
            </Typography>
            <Stack spacing={1.5}>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                  gap: 1.5,
                }}
              >
                <TextField
                  size="small"
                  label="网站名称"
                  placeholder="例如：Kimi / Moonshot"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  fullWidth
                />
                <TextField
                  size="small"
                  label="域名或测试地址"
                  placeholder="例如：kimi.moonshot.cn"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  fullWidth
                />
              </Box>
              <TextField
                size="small"
                label="简短描述（可选）"
                placeholder="例如：月之暗面长文本大模型"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                fullWidth
              />
              {formError && (
                <Typography variant="caption" color="error">
                  {formError}
                </Typography>
              )}
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                <Button
                  size="small"
                  variant="text"
                  color="inherit"
                  onClick={() => setShowAddForm(false)}
                >
                  取消
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  onClick={handleAddCustomSite}
                >
                  确认添加
                </Button>
              </Box>
            </Stack>
          </Box>
        )}

        {/* 网站卡片列表 */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            gap: 1,
            maxHeight: '52vh',
            overflowY: 'auto',
            pr: 0.5,
          }}
        >
          {allSites.map((site) => {
            const checked = selectedSites.includes(site.id)
            return (
              <Box
                key={site.id}
                onClick={() => handleToggle(site.id)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  px: 1.5,
                  py: 1.25,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor: checked
                    ? alpha(theme.palette.primary.main, 0.4)
                    : (t) =>
                        t.palette.mode === 'dark'
                          ? 'rgba(255, 255, 255, 0.08)'
                          : 'rgba(0, 0, 0, 0.06)',
                  bgcolor: checked
                    ? alpha(theme.palette.primary.main, 0.06)
                    : (t) =>
                        t.palette.mode === 'dark'
                          ? 'rgba(255, 255, 255, 0.02)'
                          : '#ffffff',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  '&:hover': {
                    bgcolor: checked
                      ? alpha(theme.palette.primary.main, 0.1)
                      : alpha(theme.palette.primary.main, 0.04),
                  },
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
                  {checked ? (
                    <CheckCircleRounded
                      sx={{
                        color: 'primary.main',
                        fontSize: 20,
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <Radio
                      checked={false}
                      size="small"
                      sx={{ p: 0, color: 'text.disabled' }}
                    />
                  )}

                  <Box sx={{ minWidth: 0 }}>
                    <Box
                      sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                    >
                      <Typography
                        variant="body2"
                        sx={{
                          fontWeight: 700,
                          fontSize: '13.5px',
                          color: checked ? 'primary.main' : 'text.primary',
                        }}
                      >
                        {site.name}
                      </Typography>
                      <Chip
                        label={site.domain}
                        size="small"
                        sx={{
                          height: 18,
                          fontSize: '10px',
                          bgcolor: (t) =>
                            t.palette.mode === 'dark'
                              ? 'rgba(255, 255, 255, 0.08)'
                              : 'rgba(0, 0, 0, 0.05)',
                        }}
                      />
                      {site.isCustom && (
                        <Chip
                          label="自定义"
                          size="small"
                          color="primary"
                          variant="outlined"
                          sx={{ height: 18, fontSize: '10px' }}
                        />
                      )}
                    </Box>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        fontSize: '11px',
                        display: 'block',
                        mt: 0.25,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {site.desc}
                    </Typography>
                  </Box>
                </Box>

                <Stack
                  direction="row"
                  spacing={0.5}
                  sx={{ alignItems: 'center', flexShrink: 0, ml: 1 }}
                >
                  {site.isCustom && (
                    <IconButton
                      size="small"
                      color="error"
                      onClick={(e) => handleDeleteCustomSite(e, site.id)}
                      title="删除自定义网站"
                      sx={{ p: 0.5 }}
                    >
                      <DeleteOutlineRounded fontSize="small" />
                    </IconButton>
                  )}
                  <Switch
                    size="small"
                    checked={checked}
                    onChange={() => handleToggle(site.id)}
                    onClick={(e) => e.stopPropagation()}
                  />
                </Stack>
              </Box>
            )
          })}
        </Box>
      </DialogContent>

      <DialogActions
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        sx={{ px: 2, py: 1.5, justifyContent: 'flex-end' }}
      >
        <Button
          variant="contained"
          color="primary"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
          sx={{ borderRadius: 2, px: 3, textTransform: 'none' }}
        >
          完成
        </Button>
      </DialogActions>
    </Dialog>
  )
}
