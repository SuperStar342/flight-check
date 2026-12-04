// F7 通知设置、F8 权限被拒、F9 保存失败；加载复用 F3，失败复用 F4，无网络复用 F5。
// 提醒类型存在账号上（多设备一致）；静音时段跟着这台手机和它的时区（T-04）。
// 时段先按整点选择，系统时间选择器（G-05）等设计定了再换。
import { space, t } from '@flightcheck/design';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Group } from '@/components/Group';
import { ListRow } from '@/components/ListRow';
import { NavBar } from '@/components/NavBar';
import { NotifyBanner } from '@/components/NotifyBanner';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { SkeletonCard } from '@/components/SkeletonCard';
import { StateBlock } from '@/components/StateBlock';
import { Toast } from '@/components/Toast';
import { Toggle } from '@/components/Toggle';
import { Txt } from '@/components/Txt';
import { minuteText, quietStore, saveNotifySettings, useNotifySettings, useQuiet, type NotifySettings } from '@/lib/alerts';
import { errorNumber } from '@/lib/api';
import { failedEmpty, isOffline } from '@/lib/cache';
import { refetchFresh, useSkeletonLimit } from '@/lib/skeleton';

type Kind = keyof NotifySettings['notify'];
const KINDS: { kind: Kind; title: 'f7.cond' | 'f7.available' | 'f7.expiring' | 'f7.outage' }[] = [
  { kind: 'price', title: 'f7.cond' },
  { kind: 'available', title: 'f7.available' },
  { kind: 'expiring', title: 'f7.expiring' },
  { kind: 'outage', title: 'f7.outage' },
];
const HOURS = Array.from({ length: 24 }, (_, h) => h * 60);

function ToggleRow({ title, sub, value, disabled, onChange }: { title: string; sub: string; value: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], paddingVertical: space[3], paddingHorizontal: space[5] }}>
      <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
        <Txt>{title}</Txt>
        <Txt variant="caption" color="ink-500">
          {sub}
        </Txt>
      </View>
      <Toggle label={title} value={value} onChange={onChange} {...(disabled ? { disabled } : {})} />
    </View>
  );
}

export default function Notifications() {
  const router = useRouter();
  const client = useQueryClient();
  const { session, query } = useNotifySettings();
  const quiet = useQuiet();
  const [failed, setFailed] = useState<NotifySettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [range, setRange] = useState(quiet.range);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  const header = <NavBar kind="back" title={t('f.notify')} onLeave={leave} />;
  const token = session.data?.token;
  const empty = failedEmpty(query) || (session.isError && !query.data);
  const slow = useSkeletonLimit(!empty && !query.data);

  if (empty || slow.overdue) {
    const retry = () => {
      slow.restart();
      void (session.isError || !session.data ? refetchFresh(client, ['session'], session.refetch) : refetchFresh(client, ['settings'], query.refetch));
    };
    return (
      <Screen header={header} center>
        <StateBlock icon="warning" title={t('f4.title')} body={t('f4.body', { errorCode: errorNumber('ST', query.error ?? session.error) })} primary={{ label: t('common.retry'), onPress: retry }} />
      </Screen>
    );
  }
  if (!query.data) {
    return (
      <Screen header={header}>
        <SkeletonCard />
        <SkeletonCard />
        <Txt variant="caption" color="ink-500" align="center" role="status">
          {t('f.loading')}
        </Txt>
      </Screen>
    );
  }

  const offline = isOffline(query);
  const settings = query.data;
  // F9: the switch goes back to what was saved, and a short note offers to try again.
  async function save(next: NotifySettings) {
    if (!token || saving) return;
    const before = settings;
    client.setQueryData(['settings', token], next);
    setSaving(true);
    setFailed(null);
    try {
      client.setQueryData(['settings', token], await saveNotifySettings(token, next));
    } catch {
      client.setQueryData(['settings', token], before);
      setFailed(next);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      header={header}
      gap={space[5]}
      footer={failed ? <Toast icon="warning" text={t('f9.toast')} actionLabel={t('common.retry')} onAction={() => void save(failed)} /> : undefined}
    >
      {offline ? <Banner kind="offline" title={t('common.offline.title')} body={t('f5.banner.body')} /> : null}
      <NotifyBanner title={t('f8.banner.body')} />
      <View style={{ gap: space[3] }}>
        <Txt variant="caption" color="ink-700" role="heading">
          {t('f7.types')}
        </Txt>
        <Group>
          {KINDS.map(({ kind, title }) => (
            <ToggleRow
              key={kind}
              title={t(title)}
              sub={t(`${title}.sub`)}
              value={settings.notify[kind]}
              disabled={offline}
              onChange={(v) => void save({ notify: { ...settings.notify, [kind]: v } })}
            />
          ))}
        </Group>
      </View>
      <View style={{ gap: space[3] }}>
        <Txt variant="caption" color="ink-700" role="heading">
          {t('f7.quiet')}
        </Txt>
        <Group>
          <ToggleRow title={t('f7.quiet.toggle')} sub={t('f7.quiet.sub')} value={quiet.on} onChange={(on) => quietStore.set({ ...quiet, on })} />
          {quiet.on ? (
            <ListRow
              icon="overnight"
              title={t('f7.quiet.range')}
              value={`${minuteText(quiet.range.startMinute)}–${minuteText(quiet.range.endMinute)}`}
              onPress={() => {
                setRange(quiet.range);
                setPicking(true);
              }}
            />
          ) : null}
        </Group>
      </View>
      <Txt variant="caption" color="ink-500">
        {t('f7.rule')}
      </Txt>
      <Sheet
        visible={picking}
        title={t('f7.quiet.range')}
        onClose={() => setPicking(false)}
        footer={
          <Button
            label={t('common.save')}
            disabled={range.startMinute === range.endMinute}
            onPress={() => {
              quietStore.set({ on: true, range });
              setPicking(false);
            }}
          />
        }
      >
        {(['startMinute', 'endMinute'] as const).map((field) => (
          <View key={field} style={{ gap: space[3] }}>
            <Txt variant="caption" color="ink-700">
              {t(field === 'startMinute' ? 'f7.quiet.start' : 'f7.quiet.end')}
            </Txt>
            <View role="radiogroup" aria-label={t(field === 'startMinute' ? 'f7.quiet.start' : 'f7.quiet.end')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {HOURS.map((m) => (
                <Chip key={m} label={minuteText(m)} selected={range[field] === m} onPress={() => setRange({ ...range, [field]: m })} />
              ))}
            </View>
          </View>
        ))}
        {range.startMinute === range.endMinute ? (
          <Txt variant="caption" color="danger" aria-live="polite">
            {t('f7.quiet.same')}
          </Txt>
        ) : null}
      </Sheet>
    </Screen>
  );
}
