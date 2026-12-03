// C2–C6 机场搜索。选中后写回草稿并返回 C1。
import { space, t } from '@flightcheck/design';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/Banner';
import { Field } from '@/components/Field';
import { Group } from '@/components/Group';
import { ListRow } from '@/components/ListRow';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { SkeletonCard } from '@/components/SkeletonCard';
import { StateBlock } from '@/components/StateBlock';
import { Txt } from '@/components/Txt';
import { ApiError, errorNumber } from '@/lib/api';
import { draftStore } from '@/lib/draft';
import { formatOffset } from '@/lib/format';
import { recentAirports, rememberAirport, useAirportSearch, type Airport } from '@/lib/monitors';
import { refetchFresh, useSkeletonLimit } from '@/lib/skeleton';

function AirportRows({ airports, onPick }: { airports: readonly Airport[]; onPick: (a: Airport) => void }) {
  return (
    <Group>
      {airports.map((a) => (
        <ListRow
          key={a.iata}
          icon="takeoff"
          title={a.city && a.city !== a.name ? `${a.city} · ${a.name}` : a.name}
          sub={t('c2.row.sub', { code: a.iata, country: a.countryName, utcOffset: formatOffset(a.utcOffsetMinutes) })}
          onPress={() => onPick(a)}
        />
      ))}
    </Group>
  );
}

export default function AirportSearch() {
  const router = useRouter();
  const client = useQueryClient();
  const { field } = useLocalSearchParams<{ field?: string }>();
  const target = field === 'to' ? 'to' : 'from';
  const [text, setText] = useState('');
  const { query, searchable, settled } = useAirportSearch(text);
  const recent = recentAirports();

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/create'));
  const pick = (a: Airport) => {
    rememberAirport(a);
    draftStore.update(target === 'from' ? { from: a } : { to: a });
    leave();
  };

  const offline = query.error instanceof ApiError && query.error.unanswered;
  const slow = useSkeletonLimit(searchable && !query.isError && (query.isPending || !settled), text.trim());
  let body;
  if (!searchable) {
    body = recent.length ? (
      <View style={{ gap: space[3] }}>
        <Txt variant="caption" color="ink-700">
          {t('c5.recent')}
        </Txt>
        <AirportRows airports={recent} onPick={pick} />
      </View>
    ) : null;
  } else if (slow.overdue) {
    body = (
      <StateBlock
        icon="warning"
        title={t('c6.title')}
        body={t('c6.body', { errorCode: errorNumber('AP', null) })}
        primary={{
          label: t('common.retry'),
          onPress: () => {
            slow.restart();
            void refetchFresh(client, ['airports'], query.refetch);
          },
        }}
      />
    );
  } else if (query.isPending || !settled) {
    body = (
      <View style={{ gap: space[3] }} role="status" aria-label={t('c3.loading')}>
        <SkeletonCard />
        <Txt variant="caption" color="ink-500" align="center">
          {t('c3.loading')}
        </Txt>
      </View>
    );
  } else if (offline) {
    body = (
      <View style={{ gap: space[4] }}>
        <Banner kind="offline" title={t('common.offline.title')} body={t('c5.banner.body')} />
        {recent.length ? <AirportRows airports={recent} onPick={pick} /> : null}
      </View>
    );
  } else if (query.isError) {
    body = (
      <StateBlock
        icon="warning"
        title={t('c6.title')}
        body={t('c6.body', { errorCode: errorNumber('AP', query.error) })}
        primary={{ label: t('common.retry'), onPress: () => void query.refetch() }}
      />
    );
  } else if (query.data.results.length === 0) {
    body = <StateBlock icon="search" title={t('c4.title', { query: text.trim() })} body={t('c4.body')} />;
  } else {
    body = <AirportRows airports={query.data.results} onPick={pick} />;
  }

  return (
    <Screen header={<NavBar kind="back" title={t(target === 'from' ? 'c2.nav.from' : 'c2.nav.to')} onLeave={leave} />}>
      <Field
        label={t('c2.field')}
        icon="search"
        value={text}
        onChangeText={setText}
        autoFocus
        autoCorrect={false}
        autoCapitalize="characters"
        returnKeyType="search"
        maxLength={40}
      />
      {body}
    </Screen>
  );
}
