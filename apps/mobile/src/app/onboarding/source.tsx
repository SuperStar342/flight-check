import { sizes, space, t, type IconName } from '@flightcheck/design';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Group } from '@/components/Group';
import { Icon } from '@/components/Icon';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { StepDots } from '@/components/StepDots';
import { Txt } from '@/components/Txt';
import { useNotifyPermission } from '@/lib/alerts';
import { useOnboarding } from '@/lib/onboarding';

const ITEMS: { icon: IconName; key: 'item1' | 'item2' | 'item3' }[] = [
  { icon: 'source', key: 'item1' },
  { icon: 'external', key: 'item2' },
  { icon: 'price', key: 'item3' },
];

export default function SourceNotice() {
  const router = useRouter();
  const { finish } = useOnboarding();
  // A3 only when the system can still show its permission dialog.
  const canAsk = useNotifyPermission().data?.canAsk === true;
  const steps = canAsk ? 3 : 2;
  return (
    <Screen
      gap={space[7]}
      header={
        <View style={{ minHeight: sizes.navSub, justifyContent: 'center' }}>
          <NavBar kind="back" title="" onLeave={() => (router.canGoBack() ? router.back() : router.replace('/onboarding'))} />
        </View>
      }
      footer={
        <>
          <StepDots count={steps} index={1} />
          <Button label={t('a2.next')} onPress={() => (canAsk ? router.push('/onboarding/notify') : finish())} />
        </>
      }
    >
      <View style={{ gap: space[3] }}>
        <Txt variant="display-md" role="heading">
          {t('a2.title')}
        </Txt>
        <Txt color="ink-700">{t('a2.body')}</Txt>
      </View>
      <Group>
        {ITEMS.map(({ icon, key }) => (
          <View key={key} style={{ flexDirection: 'row', gap: space[5], padding: space[5] }}>
            <Icon name={icon} size={24} color="brand-primary" />
            <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
              <Txt variant="body-strong">{t(`a2.${key}.title`)}</Txt>
              <Txt variant="caption" color="ink-700">
                {t(`a2.${key}.body`)}
              </Txt>
            </View>
          </View>
        ))}
      </Group>
    </Screen>
  );
}
