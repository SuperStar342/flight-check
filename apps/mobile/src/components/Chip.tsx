import { radius, sizes, space } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface ChipProps {
  label: string;
  selected: boolean;
  onPress?: () => void;
}

export function Chip({ label, selected, onPress }: ChipProps) {
  const { c } = useTheme();
  return (
    <Touch
      role="radio"
      aria-checked={selected}
      aria-label={label}
      onPress={onPress}
      style={{ minHeight: sizes.touchMin, minWidth: sizes.touchMin, justifyContent: 'center', borderRadius: radius.full }}
    >
      <View
        style={{
          minHeight: sizes.chip,
          justifyContent: 'center',
          paddingHorizontal: space[5],
          paddingVertical: space[2],
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: c[selected ? 'brand-primary' : 'border-control'],
          backgroundColor: c[selected ? 'brand-tint' : 'surface-200'],
        }}
      >
        <Txt variant="body-strong" color={selected ? 'brand-primary' : 'ink-700'}>
          {label}
        </Txt>
      </View>
    </Touch>
  );
}
