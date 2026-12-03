import { t } from '@flightcheck/design';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { StateBlock } from '@/components/StateBlock';
import { Txt } from '@/components/Txt';
import { errorNumber } from '@/lib/api';
import { useSession } from '@/lib/session';

export default function Monitors() {
  const session = useSession();
  const header = <NavBar kind="root" title={t('b.nav')} />;
  if (session.isPending) {
    return (
      <Screen header={header} bottomInset={false}>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <Txt variant="caption" color="ink-500" align="center" role="status">
          {t('b.loading')}
        </Txt>
      </Screen>
    );
  }
  if (session.isError) {
    return (
      <Screen header={header} center bottomInset={false}>
        <StateBlock
          icon="warning"
          title={t('b4.title')}
          body={t('b4.body', { errorCode: errorNumber('HM', session.error) })}
          primary={{ label: t('b4.retry'), onPress: () => void session.refetch() }}
        />
      </Screen>
    );
  }
  return (
    <Screen header={header} center bottomInset={false}>
      <StateBlock icon="plane" title={t('b3.title')} body={t('b3.body')} />
    </Screen>
  );
}
