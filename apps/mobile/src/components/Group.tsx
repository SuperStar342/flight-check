import { radius } from '@flightcheck/design';
import { Children, Fragment, type ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';

export function Group({ children, label }: { children: ReactNode; label?: string }) {
  const { c } = useTheme();
  return (
    <View
      {...(label ? { role: 'radiogroup' as const, 'aria-label': label } : {})}
      style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: c['border-subtle'], backgroundColor: c['surface-200'], overflow: 'hidden' }}
    >
      {Children.toArray(children).map((child, i) => (
        <Fragment key={i}>
          {i > 0 ? <View style={{ height: 1, backgroundColor: c['border-subtle'] }} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}
