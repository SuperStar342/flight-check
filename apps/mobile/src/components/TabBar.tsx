import { radius, sizes, space, t, type IconName } from '@flightcheck/design';
import type { ReactNode } from 'react';
import { View, type PressableProps } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface TabItemProps extends Omit<PressableProps, 'style' | 'children'> {
  icon: IconName;
  label: string;
  isFocused?: boolean;
  badge?: number;
}

export function TabItem({ icon, label, isFocused = false, badge = 0, ...rest }: TabItemProps) {
  const { c } = useTheme();
  const ink = isFocused ? 'brand-primary' : 'ink-500';
  const count = badge > 99 ? '99+' : String(badge);
  return (
    <Touch
      {...rest}
      role="tab"
      aria-selected={isFocused}
      aria-label={badge > 0 ? t('tab.a11y.unread', { label, n: badge }) : label}
      style={{ flex: 1, minHeight: sizes.tabItem, alignItems: 'center', justifyContent: 'center', gap: space[1], outlineOffset: -2 }}
    >
      <View>
        <Icon name={icon} size={24} color={ink} />
        {badge > 0 ? (
          <View
            style={{
              position: 'absolute',
              top: -4,
              left: 14,
              minWidth: 16,
              height: 16,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: space[2],
              borderRadius: radius.full,
              backgroundColor: c['brand-primary'],
            }}
          >
            <Txt variant="price-sm" color="ink-inverse" maxFontSizeMultiplier={1}>
              {count}
            </Txt>
          </View>
        ) : null}
      </View>
      <Txt variant="caption" color={ink} maxFontSizeMultiplier={1.6}>
        {label}
      </Txt>
    </Touch>
  );
}

export function TabBar({ children, bottomInset }: { children: ReactNode; bottomInset: number }) {
  const { c } = useTheme();
  return (
    <View
      role="tablist"
      style={{
        flexDirection: 'row',
        paddingHorizontal: space[5],
        paddingBottom: bottomInset,
        borderTopWidth: 1,
        borderTopColor: c['border-subtle'],
        backgroundColor: c['surface-200'],
      }}
    >
      {children}
    </View>
  );
}
