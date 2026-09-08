import { SecurityRounded } from '@mui/icons-material'
import {
  Box,
  CircularProgress,
  Stack,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material'
import { useEffect, useState } from 'react'

import { aiGroupService, type IpPureInfo } from '@/services/ai-group-service'

interface Props {
  nodeName: string
  groupName: string
}

export const AIGroupBadge = ({ nodeName, groupName }: Props) => {
  const isAIGroup = groupName === 'AI分组'

  const [info, setInfo] = useState<IpPureInfo | undefined>(() =>
    isAIGroup ? aiGroupService.getCachedIpPure(nodeName) : undefined,
  )
  const [loading, setLoading] = useState(() =>
    isAIGroup ? aiGroupService.isNodeTesting(nodeName) : false,
  )

  useEffect(() => {
    if (!isAIGroup) return
    const unsubscribe = aiGroupService.subscribe(() => {
      setInfo(aiGroupService.getCachedIpPure(nodeName))
      setLoading(aiGroupService.isNodeTesting(nodeName))
    })
    return unsubscribe
  }, [nodeName, isAIGroup])

  // Only render for nodes under AI分组
  if (!isAIGroup) {
    return null
  }

  const handleTest = async (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (loading) return
    try {
      setLoading(true)
      const res = await aiGroupService.checkNodeIpPure(nodeName)
      setInfo(res)
    } catch (err) {
      console.error(`[AIGroupBadge] 测分失败 ${nodeName}:`, err)
    } finally {
      setLoading(false)
    }
  }

  const rating = aiGroupService.getRating(info?.fraudScore)

  // 悬浮 Tooltip 内容
  const renderTooltipContent = () => {
    if (!info) {
      return (
        <Box sx={{ p: 0.5, fontSize: '12px' }}>
          <Typography
            variant="caption"
            sx={{ fontWeight: 'bold', display: 'block' }}
          >
            IPPure 纯净度检测
          </Typography>
          <Typography variant="caption" color="text.secondary">
            尚未测试，点击徽章即可测试该节点的 IP 纯净度
          </Typography>
        </Box>
      )
    }

    const fraud = info.fraudScore ?? 0
    const pure = info.pureScore ?? 100 - fraud
    const isRes = info.isResidential
    const org = info.asOrganization ?? '-'
    const country = info.country ?? info.countryCode ?? '-'
    const city = info.city ?? ''
    const ip = info.ip ?? '未知'

    return (
      <Box sx={{ p: 0.75, maxWidth: 280, fontSize: '12px' }}>
        <Stack spacing={0.5}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid rgba(255,255,255,0.1)',
              pb: 0.5,
            }}
          >
            <Typography
              variant="subtitle2"
              sx={{ fontWeight: 600, color: rating.color }}
            >
              IPPure 纯净度: {pure} 分
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              (欺诈风险分: {fraud})
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="caption" color="text.secondary">
              出口 IP:
            </Typography>
            <Typography
              variant="caption"
              sx={{ fontFamily: 'monospace', fontWeight: 500 }}
            >
              {ip}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="caption" color="text.secondary">
              地区:
            </Typography>
            <Typography variant="caption">
              {country} {city}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="caption" color="text.secondary">
              网络/ASN:
            </Typography>
            <Typography
              variant="caption"
              sx={{
                maxWidth: 160,
                textAlign: 'right',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {org}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="caption" color="text.secondary">
              IP 类型:
            </Typography>
            <Typography
              variant="caption"
              sx={{ fontWeight: 500, color: isRes ? '#4caf50' : '#ff9800' }}
            >
              {isRes === true
                ? '原生住宅 IP (Residential)'
                : isRes === false
                  ? '机房数据中心 IP (Datacenter)'
                  : '未知'}
            </Typography>
          </Box>
          {info.checkTime ? (
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                pt: 0.25,
              }}
            >
              <Typography variant="caption" color="text.disabled">
                检测时间:
              </Typography>
              <Typography variant="caption" color="text.disabled">
                {info.checkTime}
              </Typography>
            </Box>
          ) : null}
          <Typography
            variant="caption"
            sx={{
              color: 'primary.light',
              pt: 0.5,
              textAlign: 'center',
              cursor: 'pointer',
            }}
          >
            点击重新测分
          </Typography>
        </Stack>
      </Box>
    )
  }

  return (
    <Tooltip title={renderTooltipContent()} arrow placement="top">
      <Box
        onClick={handleTest}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          cursor: 'pointer',
          px: 0.75,
          py: 0.2,
          mr: 1,
          borderRadius: 1,
          backgroundColor: rating.bgColor,
          border: `1px solid ${alpha(rating.color, 0.3)}`,
          color: rating.color,
          fontSize: '11px',
          fontWeight: 600,
          transition: 'all 0.2s ease',
          '&:hover': {
            backgroundColor: alpha(rating.color, 0.22),
            borderColor: rating.color,
          },
        }}
      >
        {loading ? (
          <CircularProgress size={10} color="inherit" thickness={6} />
        ) : (
          <SecurityRounded sx={{ fontSize: 13 }} />
        )}
        <Typography
          component="span"
          sx={{ fontSize: '11px', fontWeight: 600, color: 'inherit' }}
        >
          {loading
            ? '测分中'
            : info?.fraudScore !== undefined
              ? `纯净度 ${rating.score}`
              : '测纯净度'}
        </Typography>
      </Box>
    </Tooltip>
  )
}
