import { sizes, space } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface ChoiceRowProps {
  title: string;
  sub?: string;
  selected: boolean;
  onPress: () => void;
}

export function ChoiceRow({ title, sub, selected, onPress }: ChoiceRowProps) {
  const { c } = useTheme();
  return (
    <Touch
      role="radio"
      aria-checked={selected}
      aria-label={[title, sub].filter(Boolean).join('，')}
      onPress={onPress}
      pressedStyle={{ backgroundColor: c['surface-300'] }}
      style={{
        minHeight: sizes.listRow,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[4],
        paddingVertical: space[3],
        paddingHorizontal: space[5],
        backgroundColor: c['surface-200'],
        outlineOffset: -2,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant={selected ? 'body-strong' : 'body'} color={selected ? 'brand-primary' : 'ink-900'}>
          {title}
        </Txt>
        {sub ? (
          <Txt variant="caption" color="ink-500">
            {sub}
          </Txt>
        ) : null}
      </View>
      {selected ? <Icon name="check" color="brand-primary" /> : null}
    </Touch>
  );
}
