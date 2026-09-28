import {
  AddRounded,
  CheckCircleRounded,
  CloseRounded,
  DeleteOutlineRounded,
  HubRounded,
  LanguageRounded,
  PlayArrowRounded,
  TimerRounded,
} from '@mui/icons-material'
import {
  alpha,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  InputAdornment,
  MenuItem,
  Radio,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
  useTheme,
} from '@mui/material'
import { useEffect, useMemo, useState } from 'react'

import { useProxiesData } from '@/providers/app-data-context'
import { aiGroupService } from '@/services/ai-group-service'

import {
  DEFAULT_AI_GROUP,
  DEFAULT_SELECTED_SITES,
  PRESET_AI_SITES,
  saveCustomSitesToStorage,
  type AIAutoRefreshConfig,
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
  const { proxyView } = useProxiesData()
  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDomain, setNewDomain] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newGroup, setNewGroup] = useState('')
  const [formError, setFormError] = useState('')

  const availableGroups = useMemo(() => {
    const groups = new Set<string>()
    groups.add(DEFAULT_AI_GROUP)
    if (proxyView?.groups) {
      for (const g of proxyView.groups) {
        if (!g.hidden && g.name !== 'AI测试组') {
          groups.add(g.name)
        }
      }
    }
    return Array.from(groups)
  }, [proxyView])

  const [siteGroups, setSiteGroups] = useState<Record<string, string>>(() =>
    aiGroupService.getAllSiteGroups(),
  )
  const [defaultGroup, setDefaultGroup] = useState<string>(() =>
    aiGroupService.getDefaultGroup(),
  )

  const [autoRefreshConfig, setAutoRefreshConfig] =
    useState<AIAutoRefreshConfig>(() => aiGroupService.getAutoRefreshConfig())
  const [isAutoRefreshing, setIsAutoRefreshing] = useState<boolean>(() =>
    aiGroupService.isAutoRefreshRunning(),
  )

  useEffect(() => {
    const unsub = aiGroupService.subscribe(() => {
      setAutoRefreshConfig(aiGroupService.getAutoRefreshConfig())
      setIsAutoRefreshing(aiGroupService.isAutoRefreshRunning())
      setSiteGroups(aiGroupService.getAllSiteGroups())
      setDefaultGroup(aiGroupService.getDefaultGroup())
    })
    return unsub
  }, [])

  const handleUpdateAutoRefresh = (
    newPartial: Partial<AIAutoRefreshConfig>,
  ) => {
    const updated = { ...autoRefreshConfig, ...newPartial }
    setAutoRefreshConfig(updated)
    aiGroupService.updateAutoRefreshConfig(updated)
  }

  const handleDefaultGroupChange = (newDefault: string) => {
    setDefaultGroup(newDefault)
    const updated = { ...siteGroups, default: newDefault }
    setSiteGroups(updated)
    void aiGroupService.saveSiteSettings(updated, selectedSites)
  }

  const handleSiteGroupChange = (siteId: string, group: string) => {
    const updated = { ...siteGroups }
    if (!group) {
      delete updated[siteId]
    } else {
      updated[siteId] = group
    }
    setSiteGroups(updated)
    void aiGroupService.saveSiteSettings(updated, selectedSites)
  }

  const allSites = useMemo<AISiteOption[]>(() => {
    return [...PRESET_AI_SITES, ...customSites]
  }, [customSites])

  const handleToggle = (id: string) => {
    const newSelected = selectedSites.includes(id)
      ? selectedSites.filter((item) => item !== id)
      : [...selectedSites, id]
    onChangeSelectedSites(newSelected)
    void aiGroupService.saveSiteSettings(siteGroups, newSelected)
  }

  const handleSelectAll = () => {
    const newSelected = allSites.map((s) => s.id)
    onChangeSelectedSites(newSelected)
    void aiGroupService.saveSiteSettings(siteGroups, newSelected)
  }

  const handleClearAll = () => {
    onChangeSelectedSites([])
    void aiGroupService.saveSiteSettings(siteGroups, [])
  }

  const handleResetDefaults = () => {
    const defaultIds = DEFAULT_SELECTED_SITES.filter((id) =>
      allSites.some((s) => s.id === id),
    )
    onChangeSelectedSites(defaultIds)
    void aiGroupService.saveSiteSettings(siteGroups, defaultIds)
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
      group: newGroup || undefined,
    }

    const updatedCustom = [...customSites, newSite]
    onChangeCustomSites(updatedCustom)
    saveCustomSitesToStorage(updatedCustom)

    const updatedSelected = [...selectedSites, newId]
    onChangeSelectedSites(updatedSelected)

    const updatedGroups = { ...siteGroups }
    if (newGroup) {
      updatedGroups[newId] = newGroup
      updatedGroups[trimmedDomain] = newGroup
    }
    setSiteGroups(updatedGroups)
    void aiGroupService.saveSiteSettings(updatedGroups, updatedSelected)

    // Reset form
    setNewName('')
    setNewDomain('')
    setNewDesc('')
    setNewGroup('')
    setFormError('')
    setShowAddForm(false)
  }

  const handleDeleteCustomSite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    const updatedCustom = customSites.filter((s) => s.id !== id)
    onChangeCustomSites(updatedCustom)
    saveCustomSitesToStorage(updatedCustom)

    const updatedSelected = selectedSites.filter((sId) => sId !== id)
    onChangeSelectedSites(updatedSelected)

    const updatedGroups = { ...siteGroups }
    delete updatedGroups[id]
    setSiteGroups(updatedGroups)
    void aiGroupService.saveSiteSettings(updatedGroups, updatedSelected)
  }

  const handleClose = () => {
    void aiGroupService.saveSiteSettings(siteGroups, selectedSites)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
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
              配置 AI 目标网站的分流策略组与自动化测速筛选范围
            </Typography>
          </Box>
        </Box>
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation()
            handleClose()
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
        {/* 定时自动刷新设置卡片 */}
        <Box
          sx={{
            p: 1.75,
            mb: 2,
            borderRadius: 2.5,
            border: '1px solid',
            borderColor: autoRefreshConfig.enabled
              ? alpha(theme.palette.primary.main, 0.35)
              : (t) =>
                  t.palette.mode === 'dark'
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'rgba(0, 0, 0, 0.08)',
            bgcolor: autoRefreshConfig.enabled
              ? alpha(theme.palette.primary.main, 0.04)
              : (t) =>
                  t.palette.mode === 'dark'
                    ? 'rgba(255, 255, 255, 0.02)'
                    : 'rgba(0, 0, 0, 0.02)',
            transition: 'all 0.2s ease',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
              <TimerRounded
                sx={{
                  color: autoRefreshConfig.enabled
                    ? 'primary.main'
                    : 'text.secondary',
                  fontSize: 22,
                }}
              />
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography
                    variant="subtitle2"
                    sx={{
                      fontWeight: 700,
                      fontSize: '14px',
                      color: autoRefreshConfig.enabled
                        ? 'primary.main'
                        : 'text.primary',
                    }}
                  >
                    定时自动刷新
                  </Typography>
                  {autoRefreshConfig.enabled && (
                    <Chip
                      label={`每 ${autoRefreshConfig.intervalMinutes} 分钟`}
                      size="small"
                      color="primary"
                      sx={{ height: 20, fontSize: '11px', fontWeight: 600 }}
                    />
                  )}
                  {isAutoRefreshing && (
                    <Chip
                      icon={<CircularProgress size={10} />}
                      label="正在刷新..."
                      size="small"
                      color="warning"
                      sx={{ height: 20, fontSize: '11px' }}
                    />
                  )}
                </Box>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  后台按设定分钟间隔自动测试节点，并将合格节点覆盖更新至「AI分组」
                </Typography>
              </Box>
            </Box>

            <Switch
              size="small"
              checked={autoRefreshConfig.enabled}
              onChange={(e) =>
                handleUpdateAutoRefresh({ enabled: e.target.checked })
              }
            />
          </Box>

          {autoRefreshConfig.enabled && (
            <Box
              sx={{
                mt: 1.75,
                pt: 1.5,
                borderTop: '1px dashed',
                borderColor: (t) =>
                  t.palette.mode === 'dark'
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'rgba(0, 0, 0, 0.08)',
              }}
            >
              {/* 刷新间隔设置 */}
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 1.5,
                  mb: 1.5,
                }}
              >
                <Box>
                  <Typography
                    variant="body2"
                    sx={{ fontWeight: 600, fontSize: '13px' }}
                  >
                    刷新间隔（分钟）
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ color: 'text.secondary' }}
                  >
                    可选择快捷预设或直接输入自定义分钟数
                  </Typography>
                </Box>

                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: 'center' }}
                >
                  <Stack direction="row" spacing={0.5}>
                    {[15, 30, 60, 120, 360].map((mins) => {
                      const isSelected =
                        autoRefreshConfig.intervalMinutes === mins
                      return (
                        <Chip
                          key={mins}
                          label={`${mins}m`}
                          size="small"
                          clickable
                          onClick={() =>
                            handleUpdateAutoRefresh({ intervalMinutes: mins })
                          }
                          color={isSelected ? 'primary' : 'default'}
                          variant={isSelected ? 'filled' : 'outlined'}
                          sx={{
                            height: 24,
                            fontSize: '11px',
                            fontWeight: isSelected ? 700 : 500,
                          }}
                        />
                      )
                    })}
                  </Stack>

                  <TextField
                    size="small"
                    type="number"
                    value={autoRefreshConfig.intervalMinutes}
                    onChange={(e) => {
                      const val = Math.max(1, parseInt(e.target.value, 10) || 1)
                      handleUpdateAutoRefresh({ intervalMinutes: val })
                    }}
                    slotProps={{
                      htmlInput: {
                        min: 1,
                        max: 1440,
                        style: {
                          width: 50,
                          textAlign: 'center',
                          padding: '4px 6px',
                        },
                      },
                      input: {
                        endAdornment: (
                          <InputAdornment position="end" sx={{ mr: 0.5 }}>
                            <Typography
                              variant="caption"
                              sx={{ fontSize: '11px' }}
                            >
                              分
                            </Typography>
                          </InputAdornment>
                        ),
                      },
                    }}
                    sx={{ width: 100 }}
                  />
                </Stack>
              </Box>

              {/* 刷新后优选策略（3项选择） */}
              <Box sx={{ mt: 1 }}>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 600, fontSize: '13px', mb: 0.5 }}
                >
                  刷新后优选策略
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ color: 'text.secondary', display: 'block', mb: 1 }}
                >
                  测试完成后自动过滤并剔除超时 (Timeout)
                  节点，按所选策略优选切换：
                </Typography>

                <Stack spacing={1}>
                  {[
                    {
                      key: 'keep_previous' as const,
                      title: '1. 保持上一次',
                      desc: '优先保持上一次正在使用的节点；若原节点超时或不可用，才自动切换至最优可用节点',
                    },
                    {
                      key: 'ip_pure' as const,
                      title: '2. IP纯净优先',
                      desc: '优先切换至 IP 纯净度评分最高（机房风险低、原生住宅优先）的非超时合格节点',
                    },
                    {
                      key: 'lowest_latency' as const,
                      title: '3. 延迟第一',
                      desc: '优先切换至节点真实响应延迟最低、连接速度最快且未超时的合格节点',
                    },
                  ].map((opt) => {
                    const isSelected =
                      (autoRefreshConfig.strategy || 'keep_previous') ===
                      opt.key
                    return (
                      <Box
                        key={opt.key}
                        onClick={() =>
                          handleUpdateAutoRefresh({ strategy: opt.key })
                        }
                        sx={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          p: 1.25,
                          borderRadius: 2,
                          border: '1px solid',
                          borderColor: isSelected
                            ? alpha(theme.palette.primary.main, 0.5)
                            : (t) =>
                                t.palette.mode === 'dark'
                                  ? 'rgba(255, 255, 255, 0.08)'
                                  : 'rgba(0, 0, 0, 0.06)',
                          bgcolor: isSelected
                            ? alpha(theme.palette.primary.main, 0.07)
                            : (t) =>
                                t.palette.mode === 'dark'
                                  ? 'rgba(255, 255, 255, 0.02)'
                                  : '#ffffff',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          '&:hover': {
                            bgcolor: isSelected
                              ? alpha(theme.palette.primary.main, 0.1)
                              : alpha(theme.palette.primary.main, 0.04),
                          },
                        }}
                      >
                        <Radio
                          checked={isSelected}
                          size="small"
                          sx={{ p: 0, mr: 1.25, mt: 0.25 }}
                        />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography
                            variant="body2"
                            sx={{
                              fontWeight: 700,
                              fontSize: '13px',
                              color: isSelected
                                ? 'primary.main'
                                : 'text.primary',
                            }}
                          >
                            {opt.title}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{
                              color: 'text.secondary',
                              fontSize: '11.5px',
                              display: 'block',
                              mt: 0.25,
                            }}
                          >
                            {opt.desc}
                          </Typography>
                        </Box>
                      </Box>
                    )
                  })}
                </Stack>
              </Box>

              {/* 状态栏与立即触发按钮 */}
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  mt: 1.25,
                  pt: 1,
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {autoRefreshConfig.lastRunTime
                    ? `上次刷新时间：${new Date(
                        autoRefreshConfig.lastRunTime,
                      ).toLocaleTimeString()}`
                    : '尚未执行过自动刷新'}
                </Typography>

                <Button
                  size="small"
                  variant="outlined"
                  color="primary"
                  disabled={isAutoRefreshing}
                  onClick={() => {
                    void aiGroupService.runAutoRefresh(true)
                  }}
                  startIcon={
                    isAutoRefreshing ? (
                      <CircularProgress size={12} />
                    ) : (
                      <PlayArrowRounded fontSize="small" />
                    )
                  }
                  sx={{
                    fontSize: '11px',
                    textTransform: 'none',
                    borderRadius: 3,
                    py: 0.25,
                    px: 1.25,
                  }}
                >
                  {isAutoRefreshing ? '刷新中...' : '立即执行一次'}
                </Button>
              </Box>
            </Box>
          )}
        </Box>

        {/* AI 默认分流策略组配置卡片 */}
        <Box
          sx={{
            p: 1.5,
            mb: 2,
            borderRadius: 2.5,
            border: '1px solid',
            borderColor: (t) =>
              t.palette.mode === 'dark'
                ? 'rgba(255, 255, 255, 0.08)'
                : 'rgba(0, 0, 0, 0.08)',
            bgcolor: (t) =>
              t.palette.mode === 'dark'
                ? 'rgba(255, 255, 255, 0.02)'
                : 'rgba(0, 0, 0, 0.02)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            flexWrap: 'wrap',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <HubRounded sx={{ color: 'primary.main', fontSize: 22 }} />
            <Box>
              <Typography
                variant="body2"
                sx={{ fontWeight: 700, fontSize: '13.5px' }}
              >
                AI 默认分流策略组
              </Typography>
              <Typography
                variant="caption"
                sx={{ color: 'text.secondary', fontSize: '11px' }}
              >
                选中的 AI
                网站默认路由至此策略组（亦可在下方卡片中单独指定各自的分流组）
              </Typography>
            </Box>
          </Box>

          <Select
            size="small"
            value={defaultGroup}
            onChange={(e) => handleDefaultGroupChange(e.target.value)}
            sx={{
              minWidth: 160,
              height: 32,
              fontSize: '12px',
              borderRadius: 2,
              bgcolor: (t) =>
                t.palette.mode === 'dark'
                  ? 'rgba(255, 255, 255, 0.05)'
                  : '#ffffff',
            }}
          >
            <MenuItem value="AI分组" sx={{ fontSize: '12px', fontWeight: 600 }}>
              AI分组 (默认)
            </MenuItem>
            <MenuItem value="DIRECT" sx={{ fontSize: '12px' }}>
              DIRECT (直连)
            </MenuItem>
            <MenuItem value="REJECT" sx={{ fontSize: '12px' }}>
              REJECT (拒绝)
            </MenuItem>
            <Divider sx={{ my: 0.5 }} />
            {availableGroups
              .filter((g) => g !== 'AI分组')
              .map((name) => (
                <MenuItem key={name} value={name} sx={{ fontSize: '12px' }}>
                  {name}
                </MenuItem>
              ))}
          </Select>
        </Box>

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
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                    fontSize: '12px',
                    minWidth: 70,
                  }}
                >
                  分流策略组:
                </Typography>
                <Select
                  size="small"
                  value={newGroup}
                  onChange={(e) => setNewGroup(e.target.value)}
                  displayEmpty
                  sx={{
                    minWidth: 160,
                    height: 32,
                    fontSize: '12px',
                    borderRadius: 1.5,
                  }}
                >
                  <MenuItem value="" sx={{ fontSize: '12px' }}>
                    <em>跟随默认 ({defaultGroup})</em>
                  </MenuItem>
                  <MenuItem value="AI分组" sx={{ fontSize: '12px' }}>
                    AI分组
                  </MenuItem>
                  <MenuItem value="DIRECT" sx={{ fontSize: '12px' }}>
                    DIRECT (直连)
                  </MenuItem>
                  <MenuItem value="REJECT" sx={{ fontSize: '12px' }}>
                    REJECT (拒绝)
                  </MenuItem>
                  <Divider sx={{ my: 0.5 }} />
                  {availableGroups
                    .filter((g) => g !== 'AI分组')
                    .map((name) => (
                      <MenuItem
                        key={name}
                        value={name}
                        sx={{ fontSize: '12px' }}
                      >
                        {name}
                      </MenuItem>
                    ))}
                </Select>
              </Box>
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

                    {/* 分流策略组选择 */}
                    <Box
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 0.75,
                        mt: 0.75,
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{
                          color: checked ? 'text.secondary' : 'text.disabled',
                          fontSize: '11px',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        分流组:
                      </Typography>
                      <Select
                        size="small"
                        disabled={!checked}
                        value={siteGroups[site.id] || ''}
                        onChange={(e) => {
                          handleSiteGroupChange(site.id, e.target.value)
                        }}
                        displayEmpty
                        sx={{
                          height: 24,
                          fontSize: '11px',
                          minWidth: 140,
                          maxWidth: 180,
                          borderRadius: 1.5,
                          bgcolor: (t) =>
                            t.palette.mode === 'dark'
                              ? 'rgba(255, 255, 255, 0.04)'
                              : '#ffffff',
                          '.MuiSelect-select': {
                            py: 0.2,
                            px: 1,
                            fontSize: '11px',
                            fontWeight: siteGroups[site.id] ? 600 : 400,
                            color: siteGroups[site.id]
                              ? 'primary.main'
                              : 'text.secondary',
                          },
                        }}
                      >
                        <MenuItem value="" sx={{ fontSize: '11px' }}>
                          <em>跟随默认 ({defaultGroup})</em>
                        </MenuItem>
                        <MenuItem value="AI分组" sx={{ fontSize: '11px' }}>
                          AI分组
                        </MenuItem>
                        <MenuItem value="DIRECT" sx={{ fontSize: '11px' }}>
                          DIRECT (直连)
                        </MenuItem>
                        <MenuItem value="REJECT" sx={{ fontSize: '11px' }}>
                          REJECT (拒绝)
                        </MenuItem>
                        <Divider sx={{ my: 0.5 }} />
                        {availableGroups
                          .filter((g) => g !== 'AI分组')
                          .map((name) => (
                            <MenuItem
                              key={name}
                              value={name}
                              sx={{ fontSize: '11px' }}
                            >
                              {name}
                            </MenuItem>
                          ))}
                      </Select>
                    </Box>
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
            handleClose()
          }}
          sx={{ borderRadius: 2, px: 3, textTransform: 'none' }}
        >
          完成
        </Button>
      </DialogActions>
    </Dialog>
  )
}
