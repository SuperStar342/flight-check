import { radius, space } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';

export function StepDots({ count, index }: { count: number; index: number }) {
  const { c } = useTheme();
  return (
    <View
      role="progressbar"
      aria-label={`${index + 1} / ${count}`}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={index + 1}
      style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space[3] }}
    >
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={{
            width: i === index ? 24 : 8,
            height: 8,
            borderRadius: radius.full,
            backgroundColor: c[i === index ? 'brand-primary' : 'border-control'],
          }}
        />
      ))}
    </View>
  );
}
