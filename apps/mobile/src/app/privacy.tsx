import { space, t } from '@flightcheck/design';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Banner } from '@/components/Banner';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';

const SECTIONS = ['account', 'email', 'push', 'monitor', 'device', 'not', 'rights'] as const;

export default function Privacy() {
  const router = useRouter();
  return (
    <Screen
      header={<NavBar kind="close" title={t('privacy.nav')} onLeave={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
      gap={space[6]}
    >
      <Banner kind="warn" title={t('privacy.draft.title')} body={t('privacy.draft.body')} />
      <Txt>{t('privacy.intro')}</Txt>
      {SECTIONS.map((s) => (
        <View key={s} style={{ gap: space[1] }}>
          <Txt variant="body-strong" role="heading">
            {t(`privacy.${s}.title`)}
          </Txt>
          <Txt color="ink-700">{t(`privacy.${s}.body`)}</Txt>
        </View>
      ))}
    </Screen>
  );
}
