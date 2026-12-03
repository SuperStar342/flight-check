import { radius, sizes, space, t, type IconName } from '@flightcheck/design';
import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from './Icon';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface NavBarProps {
  kind: 'root' | 'back' | 'close';
  title: string;
  onLeave?: () => void;
  action?: { icon: IconName; label: string; onPress: () => void };
}

function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress?: (() => void) | undefined }) {
  const { c } = useTheme();
  return (
    <Touch
      role="button"
      aria-label={label}
      onPress={onPress}
      pressedStyle={{ backgroundColor: c['surface-300'] }}
      style={{ width: sizes.touchMin, height: sizes.touchMin, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full }}
    >
      <Icon name={icon} size={24} color="ink-900" />
    </Touch>
  );
}

export function NavBar({ kind, title, onLeave, action }: NavBarProps) {
  const root = kind === 'root';
  return (
    <View
      style={{
        minHeight: root ? sizes.navRoot : sizes.navSub,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        paddingLeft: root ? space[5] : space[3],
        paddingRight: space[3],
      }}
    >
      {root ? null : (
        <IconButton icon={kind === 'back' ? 'chevron-left' : 'close'} label={t(kind === 'back' ? 'common.back' : 'common.close')} onPress={onLeave} />
      )}
      <Txt variant={root ? 'display-md' : 'heading'} role="heading" style={{ flex: 1 }}>
        {title}
      </Txt>
      {action ? <IconButton icon={action.icon} label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}
