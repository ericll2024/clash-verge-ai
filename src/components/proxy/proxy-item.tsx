import {
  CheckCircleOutlineRounded,
  StarBorderRounded,
  StarRounded,
} from '@mui/icons-material'
import {
  alpha,
  Box,
  IconButton,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  styled,
  type SxProps,
  type Theme,
} from '@mui/material'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BaseLoading } from '@/components/base'
import { useProxyDelayState } from '@/hooks/use-proxy-delay-state'
import delayManager from '@/services/delay'
import { sortRulesService } from '@/services/sort-rules-service'
import {
  memberDetails,
  type ProxyGroupView,
  type ResolvedProxyMember,
} from '@/types/proxy-view'

import { AIGroupBadge, AIGroupNodeSubInfo } from './ai-group'

interface Props {
  group: ProxyGroupView
  member: ResolvedProxyMember
  selected: boolean
  showType?: boolean
  sx?: SxProps<Theme>
  onClick?: (member: ResolvedProxyMember) => void
}

const Widget = styled(Box)(() => ({
  padding: '3px 6px',
  fontSize: 14,
  borderRadius: '4px',
}))

const TypeBox = styled('span')(({ theme }) => ({
  display: 'inline-block',
  border: '1px solid #ccc',
  borderColor: alpha(theme.palette.text.secondary, 0.36),
  color: alpha(theme.palette.text.secondary, 0.42),
  borderRadius: 4,
  fontSize: 10,
  marginRight: '4px',
  padding: '0 2px',
  lineHeight: 1.25,
}))

export const ProxyItem = (props: Props) => {
  const { t } = useTranslation()
  const { group, member, selected, showType = true, sx, onClick } = props
  const details = memberDetails(member)
  const unresolved = member.kind === 'unresolved'
  const name = member.ref.name
  const type = unresolved ? member.ref.reason : (details?.type ?? '')
  const now = member.kind === 'group' ? member.group.now : undefined

  // -1/<=0 为不显示，-2 为 loading
  const { delayValue, isPreset, timeout, onDelay } = useProxyDelayState(
    member,
    group.name,
  )

  const [isFavorite, setIsFavorite] = useState(() =>
    sortRulesService.isFavoriteNode(name),
  )

  useEffect(() => {
    return sortRulesService.subscribe(() => {
      setIsFavorite(sortRulesService.isFavoriteNode(name))
    })
  }, [name])

  return (
    <ListItem sx={sx}>
      <ListItemButton
        dense
        disabled={unresolved}
        selected={!unresolved && selected}
        onClick={unresolved ? undefined : () => onClick?.(member)}
        sx={[
          { borderRadius: 1 },
          ({ palette: { mode, primary } }) => {
            const bgcolor = mode === 'light' ? '#ffffff' : '#24252f'
            const selectColor = mode === 'light' ? primary.main : primary.light
            const showDelay = delayValue > 0

            return {
              '&:hover .the-check': { display: !showDelay ? 'block' : 'none' },
              '&:hover .the-delay': { display: showDelay ? 'block' : 'none' },
              '&:hover .the-icon': { display: 'none' },
              '&:hover .the-star': { display: 'inline-flex' },
              '&.Mui-selected': {
                width: `calc(100% + 3px)`,
                marginLeft: `-3px`,
                borderLeft: `3px solid ${selectColor}`,
                bgcolor:
                  mode === 'light'
                    ? alpha(primary.main, 0.15)
                    : alpha(primary.main, 0.35),
              },
              backgroundColor: bgcolor,
              marginBottom: '8px',
              minHeight: '40px',
              height: group.name === 'AI分组' ? 'auto' : '40px',
              py: group.name === 'AI分组' ? 0.75 : 0,
            }
          },
        ]}
      >
        <ListItemText
          title={name}
          secondary={
            <>
              <Box>
                <Box
                  sx={{
                    display: 'inline-block',
                    marginRight: '8px',
                    fontSize: '14px',
                    color: 'text.primary',
                  }}
                >
                  {name}
                  {showType && now && ` - ${now}`}
                </Box>
                {showType && <TypeBox>{type}</TypeBox>}
                {!unresolved && showType && details?.udp && (
                  <TypeBox>UDP</TypeBox>
                )}
                {!unresolved && showType && details?.xudp && (
                  <TypeBox>XUDP</TypeBox>
                )}
                {!unresolved && showType && details?.tfo && (
                  <TypeBox>TFO</TypeBox>
                )}
                {!unresolved && showType && details?.mptcp && (
                  <TypeBox>MPTCP</TypeBox>
                )}
                {!unresolved && showType && details?.smux && (
                  <TypeBox>SMUX</TypeBox>
                )}
              </Box>
              {group.name === 'AI分组' && !unresolved && (
                <AIGroupNodeSubInfo nodeName={name} groupName={group.name} />
              )}
            </>
          }
        />

        <ListItemIcon
          sx={{
            justifyContent: 'flex-end',
            color: 'primary.main',
            display: isPreset ? 'none' : '',
          }}
        >
          {!unresolved && (
            <IconButton
              size="small"
              className="the-star"
              title={isFavorite ? '取消收藏' : '收藏置顶'}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                sortRulesService.toggleFavoriteNode(name)
              }}
              sx={{
                p: 0.25,
                mr: 0.5,
                color: isFavorite ? '#f59e0b' : 'text.disabled',
                display: isFavorite ? 'inline-flex' : 'none',
                '&:hover': { color: '#f59e0b' },
              }}
            >
              {isFavorite ? (
                <StarRounded sx={{ fontSize: 18 }} />
              ) : (
                <StarBorderRounded sx={{ fontSize: 18 }} />
              )}
            </IconButton>
          )}

          {group.name === 'AI分组' && !unresolved && (
            <AIGroupBadge nodeName={name} groupName={group.name} />
          )}

          {!unresolved && delayValue === -2 && (
            <Widget>
              <BaseLoading />
            </Widget>
          )}

          {!unresolved && delayValue !== -2 && (
            <Widget
              className="the-check"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void onDelay()
              }}
              sx={({ palette }) => ({
                display: 'none', // hover 时显示
                ':hover': { bgcolor: alpha(palette.primary.main, 0.15) },
              })}
            >
              {t('shared.actions.check')}
            </Widget>
          )}

          {!unresolved && delayValue > 0 && (
            // 显示延迟
            <Widget
              className="the-delay"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void onDelay()
              }}
              sx={({ palette }) => ({
                color: delayManager.formatDelayColor(delayValue, timeout),
                ':hover': { bgcolor: alpha(palette.primary.main, 0.15) },
              })}
            >
              {delayManager.formatDelay(delayValue, timeout)}
            </Widget>
          )}

          {!unresolved && delayValue !== -2 && delayValue <= 0 && selected && (
            // 展示已选择的 icon
            <CheckCircleOutlineRounded
              className="the-icon"
              sx={{ fontSize: 16 }}
            />
          )}
        </ListItemIcon>
      </ListItemButton>
    </ListItem>
  )
}
