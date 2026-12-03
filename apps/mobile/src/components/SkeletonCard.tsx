import { radius, space } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';

export function SkeletonCard() {
  const { c } = useTheme();
  const bar = (width: number, height: number) => (
    <View style={{ width, height, maxWidth: '45%', borderRadius: radius.sm, backgroundColor: c['surface-300'] }} />
  );
  const row = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' } as const;
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{
        gap: space[5],
        padding: space[5],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: c['border-subtle'],
        backgroundColor: c['surface-200'],
      }}
    >
      <View style={row}>
        {bar(64, 20)}
        {bar(64, 20)}
      </View>
      {bar(180, 14)}
      <View style={row}>
        {bar(88, 24)}
        {bar(128, 32)}
      </View>
      <View style={row}>
        {bar(110, 14)}
        {bar(72, 14)}
      </View>
    </View>
  );
}
