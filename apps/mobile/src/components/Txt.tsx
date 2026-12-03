import { typeStyles, type ColorToken, type TypeStyle } from '@flightcheck/design';
import type { ReactNode } from 'react';
import { Text, type StyleProp, type TextProps, type TextStyle } from 'react-native';
import { useTheme } from '@/theme/theme';
import { monoStyle, textStyle } from '@/theme/typography';

export interface TxtProps extends Omit<TextProps, 'style' | 'children'> {
  variant?: TypeStyle;
  color?: ColorToken;
  align?: 'left' | 'center' | 'right';
  style?: StyleProp<TextStyle>;
  children: ReactNode;
}

// 金额与百分比永远用等宽字体。
const AMOUNT = /((?:[A-Z]{2})?[¥$€]\d[\d,]*(?:\.\d+)?|[A-Z]{3} \d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?%)/;

function withMono(text: string, variant: TypeStyle): ReactNode {
  const parts = text.split(AMOUNT);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <Text key={i} style={monoStyle(variant)}>
        {part}
      </Text>
    ) : (
      part
    ),
  );
}

export function Txt({ variant = 'body', color = 'ink-900', align, style, children, ...rest }: TxtProps) {
  const { c } = useTheme();
  const content = typeof children === 'string' && typeStyles[variant].family === 'sans' ? withMono(children, variant) : children;
  return (
    <Text {...rest} style={[textStyle(variant), { color: c[color] }, align ? { textAlign: align } : null, style]}>
      {content}
    </Text>
  );
}
