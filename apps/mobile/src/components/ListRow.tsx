import { sizes, space, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface ListRowProps {
  title: string;
  sub?: string;
  value?: string;
  icon?: IconName;
  onPress?: () => void;
  /** 会离开 App 时的朗读补充。 */
  a11yHint?: string;
}

export function ListRow({ title, sub, value, icon, onPress, a11yHint }: ListRowProps) {
  const { c } = useTheme();
  const body = (
    <>
      {icon ? <Icon name={icon} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt>{title}</Txt>
        {sub ? (
          <Txt variant="caption" color="ink-500">
            {sub}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt color="ink-500" align="right" style={{ flexShrink: 1 }}>
          {value}
        </Txt>
      ) : null}
      {onPress ? <Icon name="chevron-right" color="ink-500" /> : null}
    </>
  );
  const style = {
    minHeight: sizes.listRow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    paddingVertical: space[3],
    paddingHorizontal: space[5],
    backgroundColor: c['surface-200'],
  } as const;
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Touch
      role="button"
      aria-label={[title, sub, value, a11yHint].filter(Boolean).join('，')}
      onPress={onPress}
      style={[style, { outlineOffset: -2 }]}
      pressedStyle={{ backgroundColor: c['surface-300'] }}
    >
      {body}
    </Touch>
  );
}
