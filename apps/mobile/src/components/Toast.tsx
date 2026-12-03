import { radius, sizes, space, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface ToastProps {
  icon?: IconName;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function Toast({ icon = 'check', text, actionLabel, onAction }: ToastProps) {
  const { c } = useTheme();
  return (
    <View
      role="status"
      aria-live="polite"
      style={{
        minHeight: sizes.buttonLg,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[4],
        paddingHorizontal: space[5],
        borderRadius: radius.md,
        backgroundColor: c['ink-900'],
      }}
    >
      <Icon name={icon} color="surface-200" />
      <Txt variant="body-strong" color="surface-200" style={{ flex: 1, paddingVertical: space[4] }}>
        {text}
      </Txt>
      {actionLabel ? (
        <Touch
          role="button"
          aria-label={actionLabel}
          onPress={onAction}
          style={{ minWidth: sizes.touchMin, minHeight: sizes.buttonLg, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm }}
        >
          <Txt variant="body-strong" color="surface-200">
            {actionLabel}
          </Txt>
        </Touch>
      ) : null}
    </View>
  );
}
