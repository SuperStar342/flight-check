import { radius, space, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Txt } from './Txt';

export interface StateBlockProps {
  icon: IconName;
  title: string;
  body: string;
  primary?: { label: string; onPress: () => void };
  secondary?: { label: string; onPress: () => void };
}

export function StateBlock({ icon, title, body, primary, secondary }: StateBlockProps) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: space[5], paddingVertical: space[8], paddingHorizontal: space[5] }}>
      <View
        style={{ width: 72, height: 72, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: c['surface-300'] }}
      >
        <Icon name={icon} size={32} />
      </View>
      <View style={{ alignSelf: 'stretch', gap: space[3] }}>
        <Txt variant="heading" align="center" role="heading">
          {title}
        </Txt>
        <Txt color="ink-700" align="center">
          {body}
        </Txt>
      </View>
      {primary || secondary ? (
        <View style={{ alignItems: 'center', gap: space[3] }}>
          {primary ? <Button label={primary.label} onPress={primary.onPress} /> : null}
          {secondary ? <Button variant="ghost" label={secondary.label} onPress={secondary.onPress} /> : null}
        </View>
      ) : null}
    </View>
  );
}
