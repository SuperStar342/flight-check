import { radius, sizes } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Touch } from './Touch';

export interface ToggleProps {
  label: string;
  value: boolean;
  onChange?: (value: boolean) => void;
  disabled?: boolean;
}

export function Toggle({ label, value, onChange, disabled = false }: ToggleProps) {
  const { c } = useTheme();
  return (
    <Touch
      role="switch"
      aria-checked={value}
      aria-label={label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => onChange?.(!value)}
      style={{ width: sizes.toggleWidth, height: sizes.touchMin, justifyContent: 'center', borderRadius: radius.full }}
    >
      <View
        style={{
          height: sizes.toggleHeight,
          borderRadius: radius.full,
          paddingHorizontal: 2,
          justifyContent: 'center',
          alignItems: value ? 'flex-end' : 'flex-start',
          borderWidth: 1,
          borderColor: c[value ? 'brand-primary' : 'border-control'],
          backgroundColor: c[value ? 'brand-primary' : 'surface-300'],
        }}
      >
        <View style={{ width: 26, height: 26, borderRadius: radius.full, backgroundColor: c[value ? 'ink-inverse' : 'border-control'] }} />
      </View>
    </Touch>
  );
}
