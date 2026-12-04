import { radius, sizes, space, t, type ColorToken, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export type BannerKind = 'info' | 'warn' | 'danger' | 'offline';

export interface BannerProps {
  kind: BannerKind;
  title: string;
  body?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  /** 可关闭的提示条（B7）。 */
  onDismiss?: () => void;
}

const LOOKS: Record<BannerKind, { bg: ColorToken; fg: ColorToken; action: ColorToken; icon: IconName }> = {
  info: { bg: 'brand-tint', fg: 'brand-primary', action: 'brand-primary', icon: 'info' },
  warn: { bg: 'warn-tint', fg: 'warn', action: 'warn', icon: 'warning' },
  danger: { bg: 'surface-200', fg: 'danger', action: 'danger', icon: 'warning' },
  offline: { bg: 'surface-300', fg: 'ink-700', action: 'ink-900', icon: 'wifi-off' },
};

export function Banner({ kind, title, body, icon, actionLabel, onAction, onDismiss }: BannerProps) {
  const { c } = useTheme();
  const look = LOOKS[kind];
  return (
    <View
      role={kind === 'danger' ? 'alert' : 'status'}
      style={{
        flexDirection: 'row',
        gap: space[4],
        padding: space[4],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: c[kind === 'danger' ? 'danger' : look.bg],
        backgroundColor: c[look.bg],
      }}
    >
      <Icon name={icon ?? look.icon} color={look.fg} />
      <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
        <Txt variant="body-strong" color={look.fg}>
          {title}
        </Txt>
        {body ? (
          <Txt variant="caption" color="ink-700">
            {body}
          </Txt>
        ) : null}
        {actionLabel ? (
          <Touch
            role="button"
            aria-label={actionLabel}
            onPress={onAction}
            style={{
              minHeight: sizes.touchMin,
              minWidth: sizes.touchMin,
              alignSelf: 'flex-start',
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[2],
              borderRadius: radius.sm,
            }}
          >
            <Txt variant="body-strong" color={look.action}>
              {actionLabel}
            </Txt>
            <Icon name="chevron-right" size={16} color={look.action} />
          </Touch>
        ) : null}
      </View>
      {onDismiss ? (
        <Touch
          role="button"
          aria-label={t('common.close')}
          onPress={onDismiss}
          style={{ width: sizes.touchMin, height: sizes.touchMin, marginTop: -space[3], marginRight: -space[3], alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm }}
        >
          <Icon name="close" size={20} color="ink-500" />
        </Touch>
      ) : null}
    </View>
  );
}
