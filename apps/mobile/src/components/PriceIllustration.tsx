import { radius, t } from '@flightcheck/design';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { TrendBadge } from './TrendBadge';
import { Txt } from './Txt';

const LINE = 'M24 92H94V128H164V112H220V176H280V214H334';

export function PriceIllustration() {
  const { c } = useTheme();
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{
        aspectRatio: 358 / 300,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: c['border-subtle'],
        backgroundColor: c['surface-200'],
        overflow: 'hidden',
      }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 358 300" fill="none">
        <Path d="M0 75H358M0 150H358M0 225H358" stroke={c['border-subtle']} />
        <Path d={`${LINE}V300H24Z`} fill={c['brand-tint']} />
        <Path d={LINE} stroke={c['brand-primary']} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M24 236H334" stroke={c['border-control']} strokeWidth={1.5} strokeDasharray="4 5" />
        <Circle cx={334} cy={214} r={6} fill={c['brand-primary']} stroke={c['surface-200']} strokeWidth={2} />
      </Svg>
      <View style={{ position: 'absolute', right: 24, top: 24 }}>
        <Icon name="plane" size={32} color="brand-primary" />
      </View>
      <View style={{ position: 'absolute', left: '6.7%', top: '21%' }}>
        <Txt variant="price-md" color="ink-700" maxFontSizeMultiplier={1.2}>
          ¥2,480
        </Txt>
      </View>
      <View style={{ position: 'absolute', right: '6%', top: '34%', alignItems: 'flex-end', gap: 4 }}>
        <TrendBadge delta={-0.202} />
        <Txt variant="price-lg" maxFontSizeMultiplier={1.2}>
          ¥1,980
        </Txt>
      </View>
      <View style={{ position: 'absolute', left: '6.7%', top: '81%' }}>
        <Txt variant="caption" color="ink-700" maxFontSizeMultiplier={1.2}>
          {`${t('c.cond.target')} ¥2,000`}
        </Txt>
      </View>
    </View>
  );
}
