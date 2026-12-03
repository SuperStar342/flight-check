import { typeStyles, type TypeStyle } from '@flightcheck/design';
import { Platform, type TextStyle } from 'react-native';

const family = {
  sans: Platform.select({ web: 'Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif', default: 'Inter' }),
  mono: Platform.select({
    web: '"JetBrains Mono", ui-monospace, Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace',
    default: 'JetBrains Mono',
  }),
};

export function textStyle(variant: TypeStyle): TextStyle {
  const s = typeStyles[variant];
  return {
    fontFamily: family[s.family],
    fontSize: s.fontSize,
    lineHeight: s.lineHeight,
    fontWeight: s.fontWeight,
    letterSpacing: s.letterSpacing,
    includeFontPadding: false,
  };
}

export function monoStyle(variant: TypeStyle): TextStyle {
  return { fontFamily: family.mono, fontWeight: Number(typeStyles[variant].fontWeight) >= 600 ? '600' : '500', letterSpacing: 0 };
}
