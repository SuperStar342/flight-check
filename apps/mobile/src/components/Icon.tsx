import { icons, type ColorToken, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/theme/theme';

export interface IconProps {
  name: IconName;
  size?: 16 | 20 | 24 | 32;
  color?: ColorToken;
  /** 单独出现、没有同义文字时必须给。 */
  label?: string;
}

export function Icon({ name, size = 20, color = 'ink-700', label }: IconProps) {
  const { c } = useTheme();
  const a11y = label
    ? ({ accessible: true, role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' } as const);
  return (
    <View {...a11y} style={{ width: size, height: size, flexShrink: 0 }}>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path d={icons[name]} stroke={c[color]} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
