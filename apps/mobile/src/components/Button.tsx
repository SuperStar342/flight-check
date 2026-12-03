import { radius, sizes, space, t, type ColorToken, type IconName } from '@flightcheck/design';
import type { StyleProp, ViewStyle } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerFill';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'lg' | 'md';
  icon?: IconName;
  /** 会离开 App 的按钮必须标出来。 */
  external?: boolean;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}

interface Look {
  bg?: ColorToken;
  fg: ColorToken;
  border?: ColorToken;
  pressed: ColorToken;
}

const LOOKS: Record<ButtonVariant, Look> = {
  primary: { bg: 'brand-primary', fg: 'ink-inverse', pressed: 'brand-primary-hover' },
  secondary: { bg: 'surface-200', fg: 'ink-900', border: 'border-control', pressed: 'surface-300' },
  ghost: { fg: 'brand-primary', pressed: 'surface-300' },
  danger: { bg: 'surface-200', fg: 'danger', border: 'danger', pressed: 'surface-300' },
  dangerFill: { bg: 'danger', fg: 'ink-inverse', pressed: 'danger' },
};

const OFF: Look = { bg: 'surface-300', fg: 'ink-500', pressed: 'surface-300' };

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  external = false,
  disabled = false,
  busy = false,
  style,
}: ButtonProps) {
  const { c } = useTheme();
  const off = disabled || busy;
  const look = off ? OFF : LOOKS[variant];
  return (
    <Touch
      role="button"
      aria-label={external ? `${label}，${t('common.leaveApp.a11y')}` : label}
      aria-disabled={off}
      aria-busy={busy}
      disabled={off}
      onPress={onPress}
      pressedStyle={{ backgroundColor: c[look.pressed] }}
      style={[
        {
          minHeight: size === 'lg' ? sizes.buttonLg : sizes.buttonMd,
          minWidth: sizes.touchMin,
          paddingHorizontal: size === 'lg' ? space[6] : space[5],
          paddingVertical: space[3],
          borderRadius: radius.md,
          borderWidth: look.border ? 1 : 0,
          borderColor: look.border ? c[look.border] : undefined,
          backgroundColor: look.bg ? c[look.bg] : undefined,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[3],
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} color={look.fg} /> : null}
      <Txt variant="body-strong" color={look.fg} align="center" style={{ flexShrink: 1 }}>
        {label}
      </Txt>
      {external ? <Icon name="external" size={16} color={look.fg} /> : null}
    </Touch>
  );
}
