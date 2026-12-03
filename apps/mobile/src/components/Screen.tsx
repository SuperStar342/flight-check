import { sizes, space } from '@flightcheck/design';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/theme';

export interface ScreenProps {
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** 内容不足一屏时垂直居中，用于空态与错误态。 */
  center?: boolean;
  gap?: number;
  /** 页签根页面的底部安全区由 TabBar 处理。 */
  bottomInset?: boolean;
}

export function Screen({ header, footer, children, center = false, gap = space[4], bottomInset = true }: ScreenProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = bottomInset ? insets.bottom : 0;
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: c['surface-100'] }}>
      {header}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: center ? 'center' : 'flex-start',
          gap,
          paddingTop: space[3],
          paddingHorizontal: sizes.gutter,
          paddingBottom: space[7] + (footer ? 0 : bottom),
        }}
      >
        {children}
      </ScrollView>
      {footer ? (
        <View style={{ gap: space[3], paddingTop: space[3], paddingHorizontal: sizes.gutter, paddingBottom: space[5] + bottom }}>{footer}</View>
      ) : null}
    </View>
  );
}
