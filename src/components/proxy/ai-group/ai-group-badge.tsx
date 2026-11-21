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

import { formatCountryDisplay } from './ai-sites-data'

interface BadgeProps {
  nodeName: string
  groupName: string
}

export const AIGroupBadge = ({ nodeName, groupName }: BadgeProps) => {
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

  const rating = aiGroupService.getRating(info?.fraudScore, info?.levelLabel)

  // 悬浮 Tooltip 内容
  const renderTooltipContent = () => {
    if (!info) {
      return (
        <Box sx={{ p: 0.5, fontSize: '12px' }}>
          <Typography
            variant="caption"
            sx={{ fontWeight: 'bold', display: 'block' }}
          >
            IP for AI 环境质量检测 (ipforai.cc)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            尚未测试，点击徽章即可检测 ChatGPT 实际看到的出口
            IP、地区、机房/家宽属性与环境质量分
          </Typography>
        </Box>
      )
    }

    const isRes = info.isResidential
    const org = info.asOrganization
      ? info.asn
        ? `AS${info.asn} ${info.asOrganization}`
        : info.asOrganization
      : info.asn
        ? `AS${info.asn}`
        : '-'
    const country = info.country ?? info.countryCode ?? '-'
    const city = info.city ?? info.region ?? ''
    const ip = info.ip ?? '未知'
    const ipTypeLabel =
      info.ipTypeLabel || (isRes ? '家庭宽带 / 运营商' : '数据中心 / 云服务商')

    return (
      <Box sx={{ p: 0.75, maxWidth: 310, fontSize: '12px' }}>
        <Stack spacing={0.5}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid rgba(255,255,255,0.1)',
              pb: 0.5,
              gap: 1,
            }}
          >
            <Typography
              variant="subtitle2"
              sx={{ fontWeight: 700, color: rating.color }}
            >
              IP for AI: {rating.text}
            </Typography>
            {info.colo && (
              <Typography
                variant="caption"
                sx={{
                  px: 0.6,
                  py: 0.1,
                  borderRadius: 0.5,
                  bgcolor: 'rgba(255,255,255,0.12)',
                  fontFamily: 'monospace',
                  fontSize: '10px',
                }}
              >
                CF: {info.colo}
              </Typography>
            )}
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
            <Typography variant="caption" color="text.secondary">
              ChatGPT 出口:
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
                maxWidth: 185,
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
              网络属性:
            </Typography>
            <Typography
              variant="caption"
              sx={{
                fontWeight: 500,
                color: isRes ? '#4caf50' : 'inherit',
              }}
            >
              {ipTypeLabel}
              {info.routeTypeLabel ? ` · ${info.routeTypeLabel}` : ''}
            </Typography>
          </Box>
          {info.riskLevelLabel && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">
                风险画像:
              </Typography>
              <Typography variant="caption">{info.riskLevelLabel}</Typography>
            </Box>
          )}
          {info.deductions && info.deductions.length > 0 && (
            <Box
              sx={{
                mt: 0.5,
                pt: 0.5,
                borderTop: '1px dashed rgba(255,255,255,0.12)',
              }}
            >
              <Typography
                variant="caption"
                sx={{ color: 'text.secondary', display: 'block', mb: 0.25 }}
              >
                环境分扣分项 (ipforai.cc):
              </Typography>
              {info.deductions.slice(0, 4).map((reason, idx) => (
                <Typography
                  key={idx}
                  variant="caption"
                  sx={{
                    display: 'block',
                    color: 'warning.light',
                    fontSize: '11px',
                    lineHeight: 1.35,
                  }}
                >
                  · {reason}
                </Typography>
              ))}
            </Box>
          )}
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
            点击重新测分 (ipforai.cc/chatgpt-check)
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
            ? '检测中'
            : info?.fraudScore !== undefined
              ? rating.text
              : '测环境分'}
        </Typography>
      </Box>
    </Tooltip>
  )
}

/**
 * 节点下方详细信息组件（显示与 ippure.com 一致的风险逻辑，如 63% 中度风险）
 */
export const AIGroupNodeSubInfo = ({
  nodeName,
  groupName,
  mini = false,
}: {
  nodeName: string
  groupName: string
  mini?: boolean
}) => {
  const isAIGroup = groupName === 'AI分组'

  const [info, setInfo] = useState<IpPureInfo | undefined>(() =>
    isAIGroup ? aiGroupService.getCachedIpPure(nodeName) : undefined,
  )
  const [cachedDelay, setCachedDelay] = useState<number | undefined>(() =>
    isAIGroup ? aiGroupService.getCachedDelay(nodeName) : undefined,
  )
  const [isManual, setIsManual] = useState(() =>
    isAIGroup ? aiGroupService.isManualNode(nodeName) : false,
  )

  useEffect(() => {
    if (!isAIGroup) return
    const unsubscribe = aiGroupService.subscribe(() => {
      setInfo(aiGroupService.getCachedIpPure(nodeName))
      setCachedDelay(aiGroupService.getCachedDelay(nodeName))
      setIsManual(aiGroupService.isManualNode(nodeName))
    })
    return unsubscribe
  }, [nodeName, isAIGroup])

  if (!isAIGroup) return null

  const countryDisplay = formatCountryDisplay(info?.countryCode, info?.country)
  const exitText = countryDisplay || info?.ip || ''
  const fullTooltip = [
    isManual ? '【手动加入】绕过测试并受保护' : '',
    countryDisplay
      ? `出口归属: ${countryDisplay}${info?.city ? ` · ${info.city}` : ''}`
      : '',
    info?.ip ? `出口 IP: ${info.ip}` : '',
    cachedDelay && cachedDelay > 0 ? `测试延迟: ${cachedDelay}ms` : '',
  ]
    .filter(Boolean)
    .join('\n')

  if (
    !info ||
    (info.pureScore === undefined && info.fraudScore === undefined)
  ) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          mt: 0.25,
          color: 'text.secondary',
          fontSize: '11px',
        }}
      >
        {isManual && (
          <Box
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              px: 0.6,
              py: 0.1,
              borderRadius: 0.5,
              bgcolor: (theme) => alpha(theme.palette.secondary.main, 0.12),
              color: 'secondary.main',
              fontWeight: 600,
              fontSize: '10px',
              mr: 0.25,
            }}
          >
            手动加入
          </Box>
        )}
        <SecurityRounded sx={{ fontSize: 12, opacity: 0.5 }} />
        <span>IP for AI: 尚未检测</span>
        {exitText && (
          <Typography
            variant="caption"
            component="span"
            title={fullTooltip}
            sx={{
              color: 'text.secondary',
              fontSize: '10.5px',
              ml: 0.5,
            }}
          >
            出口 IP: {exitText}
          </Typography>
        )}
      </Box>
    )
  }

  const rating = aiGroupService.getRating(info.fraudScore, info.levelLabel)
  const isRes = info.isResidential

  if (mini) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 0.6,
          mt: 0.35,
          fontSize: '11px',
          lineHeight: 1.3,
        }}
      >
        {isManual && (
          <Box
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              px: 0.5,
              py: 0.1,
              borderRadius: 0.5,
              bgcolor: (theme) => alpha(theme.palette.secondary.main, 0.12),
              color: 'secondary.main',
              fontWeight: 600,
              fontSize: '10px',
              flexShrink: 0,
            }}
          >
            手动
          </Box>
        )}
        <Box
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            px: 0.6,
            py: 0.1,
            borderRadius: 0.5,
            bgcolor: rating.bgColor,
            color: rating.color,
            fontWeight: 600,
            fontSize: '10.5px',
            flexShrink: 0,
          }}
        >
          {rating.text}
        </Box>
        {isRes === true && (
          <span
            style={{
              fontSize: '10px',
              fontWeight: 500,
              color: '#4caf50',
              flexShrink: 0,
            }}
          >
            原生住宅
          </span>
        )}
        {exitText && (
          <Typography
            variant="caption"
            component="span"
            title={fullTooltip}
            sx={{
              color: 'text.secondary',
              fontSize: '10.5px',
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            出口 IP: {exitText}
          </Typography>
        )}
      </Box>
    )
  }

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 1,
        mt: 0.35,
        fontSize: '12px',
      }}
    >
      {isManual && (
        <Box
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            px: 0.6,
            py: 0.15,
            borderRadius: 0.75,
            bgcolor: (theme) => alpha(theme.palette.secondary.main, 0.12),
            border: (theme) =>
              `1px solid ${alpha(theme.palette.secondary.main, 0.25)}`,
            color: 'secondary.main',
            fontWeight: 600,
            fontSize: '11px',
          }}
        >
          手动加入
        </Box>
      )}
      <Box
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          px: 0.75,
          py: 0.15,
          borderRadius: 0.75,
          bgcolor: rating.bgColor,
          border: `1px solid ${alpha(rating.color, 0.25)}`,
          color: rating.color,
          fontWeight: 600,
          fontSize: '11.5px',
        }}
      >
        <SecurityRounded sx={{ fontSize: 13 }} />
        {rating.text}
      </Box>

      {exitText && (
        <Typography
          variant="caption"
          title={fullTooltip}
          sx={{
            color: 'text.secondary',
            fontSize: '11px',
          }}
        >
          出口 IP:{' '}
          {countryDisplay ? `${countryDisplay} (${info.ip || '-'})` : info.ip}
        </Typography>
      )}

      {isRes === true && (
        <Typography
          variant="caption"
          sx={{
            fontSize: '11px',
            fontWeight: 500,
            color: '#4caf50',
          }}
        >
          原生住宅 IP
        </Typography>
      )}
    </Box>
  )
}
