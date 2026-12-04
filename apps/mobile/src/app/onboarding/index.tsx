import { radius, sizes, space, t } from '@flightcheck/design';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { PriceIllustration } from '@/components/PriceIllustration';
import { Screen } from '@/components/Screen';
import { StepDots } from '@/components/StepDots';
import { Touch } from '@/components/Touch';
import { Txt } from '@/components/Txt';
import { useNotifyPermission } from '@/lib/alerts';
import { useOnboarding } from '@/lib/onboarding';

export default function Value() {
  const router = useRouter();
  const { finish } = useOnboarding();
  // A3 only when the system can still show its permission dialog.
  const canAsk = useNotifyPermission().data?.canAsk === true;
  const steps = canAsk ? 3 : 2;
  return (
    <Screen
      gap={space[8]}
      header={
        <View style={{ minHeight: sizes.navSub, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: space[3] }}>
          <Button variant="ghost" size="md" label={t('a1.skip')} onPress={finish} />
        </View>
      }
      footer={
        <>
          <StepDots count={steps} index={0} />
          <Touch
            role="link"
            aria-label={t('a1.privacy')}
            onPress={() => router.push('/privacy')}
            style={{ minHeight: sizes.touchMin, justifyContent: 'center', borderRadius: radius.sm }}
          >
            <Txt variant="caption" color="ink-700" align="center" style={{ textDecorationLine: 'underline' }}>
              {t('a1.privacy')}
            </Txt>
          </Touch>
          <Button label={t('a1.next')} onPress={() => router.push('/onboarding/source')} />
        </>
      }
    >
      <PriceIllustration />
      <View style={{ gap: space[3] }}>
        <Txt variant="display-md" role="heading">
          {t('a1.title')}
        </Txt>
        <Txt color="ink-700">{t('a1.body')}</Txt>
      </View>
    </Screen>
  );
}
