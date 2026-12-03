import { t } from '@flightcheck/design';
import { useRouter } from 'expo-router';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { StateBlock } from '@/components/StateBlock';

export default function Alerts() {
  const router = useRouter();
  return (
    <Screen header={<NavBar kind="root" title={t('e.nav')} />} center bottomInset={false}>
      <StateBlock
        icon="alert"
        title={t('e3.title')}
        body={t('e3.body')}
        primary={{ label: t('e3.action'), onPress: () => router.navigate('/') }}
      />
    </Screen>
  );
}
