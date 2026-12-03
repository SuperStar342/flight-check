import { useState, type ReactNode } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/theme';

export interface TouchProps extends Omit<PressableProps, 'style' | 'children'> {
  style?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

const keyboardFocus = (target: unknown) =>
  Platform.OS !== 'web' || (target as { matches?: (s: string) => boolean }).matches?.(':focus-visible') === true;

export function Touch({ style, pressedStyle, onFocus, onBlur, children, ...rest }: TouchProps) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      {...rest}
      onFocus={(e) => {
        setFocused(keyboardFocus(e.target));
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={({ pressed }) => [
        style,
        pressed ? pressedStyle : null,
        {
          outlineColor: c['focus-ring'],
          outlineStyle: 'solid',
          outlineOffset: 2,
          outlineWidth: focused ? 2 : 0,
        },
      ]}
    >
      {children}
    </Pressable>
  );
}
