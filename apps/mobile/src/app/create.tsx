// C1 新建监测（舱位和乘客在 C1b 面板里选），以及 C8 校验错误、C9 重复、C12 已满、C13 无网络、C14 提交失败。
import { radius, sizes, space, t } from '@flightcheck/design';
import { CABINS, CONDITION_TYPES, type Cabin, type ConditionInput } from '@flightcheck/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Group } from '@/components/Group';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { StateBlock } from '@/components/StateBlock';
import { Touch } from '@/components/Touch';
import { Txt } from '@/components/Txt';
import { errorNumber, type ApiError } from '@/lib/api';
import { conditionShort, parseDrop, parseTarget as parseTargetIn, sameCondition, targetTooLow } from '@/lib/condition';
import { draftStore, hasContent, useDraft, type Draft } from '@/lib/draft';
import { cabinName, formatDay } from '@/lib/format';
import { changeCondition, newSubmitKey, submitMonitor, useMonitors, type MonitorRequest } from '@/lib/monitors';
import { cardProps } from '@/lib/cards';
import { MonitorCard } from '@/components/MonitorCard';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/theme';

// 设置里的默认币种在 M5 做，之前固定人民币（T-05）。
const CURRENCY = 'CNY';

type FieldName = 'from' | 'to' | 'depart' | 'return' | 'target' | 'drop';
type Panel =
  | { kind: 'duplicate'; monitorId: string }
  | { kind: 'limit'; max: number }
  | { kind: 'offline' }
  | { kind: 'timeout'; error: ApiError }
  | { kind: 'refused'; error: ApiError };

const PROBLEM_FIELD: Record<string, [FieldName, string]> = {
  same_airport: ['to', 'c8.sameAirport'],
  origin_invalid: ['from', 'c8.from'],
  origin_unknown: ['from', 'c8.from'],
  destination_invalid: ['to', 'c8.to'],
  destination_unknown: ['to', 'c8.to'],
  depart_invalid: ['depart', 'c8.date'],
  depart_too_soon: ['depart', 'c8.dateSoon'],
  depart_too_far: ['depart', 'c8.dateFar'],
  return_invalid: ['return', 'c8.return'],
  return_before_depart: ['return', 'c8.returnOrder'],
  return_too_far: ['return', 'c8.dateFar'],
  target_invalid: ['target', 'c8.target'],
  drop_invalid: ['drop', 'c8.drop'],
};

const parseTarget = (text: string) => parseTargetIn(text, CURRENCY);

/** C8: what can be checked before asking the server. */
function check(d: Draft): Partial<Record<FieldName, string>> {
  const e: Partial<Record<FieldName, string>> = {};
  if (!d.from) e.from = t('c8.from');
  if (!d.to) e.to = t('c8.to');
  else if (d.from && d.from.iata === d.to.iata) e.to = t('c8.sameAirport');
  if (!d.departDate) e.depart = t('c8.date');
  if (d.trip === 'round' && !d.returnDate) e.return = t('c8.return');
  if (d.condition === 'target' && parseTarget(d.target) === null) e.target = t('c8.target');
  if (d.condition === 'drop' && parseDrop(d.drop) === null) e.drop = t('c8.drop');
  return e;
}

function toRequest(d: Draft): MonitorRequest | null {
  if (!d.from || !d.to || !d.departDate) return null;
  const condition: ConditionInput =
    d.condition === 'target' ? { type: 'target', targetMinor: parseTarget(d.target) ?? 0 } : d.condition === 'drop' ? { type: 'drop', dropPercent: Number(d.drop) } : { type: 'any' };
  return {
    origin: d.from.iata,
    destination: d.to.iata,
    departDate: d.departDate,
    returnDate: d.trip === 'round' ? d.returnDate : null,
    cabin: d.cabin,
    adults: d.adults,
    currency: CURRENCY,
    condition,
  };
}

function FieldError({ text }: { text?: string | undefined }) {
  return text ? (
    <Txt variant="caption" color="danger" aria-live="polite">
      {text}
    </Txt>
  ) : null;
}

function Stepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { c } = useTheme();
  const button = (icon: 'minus' | 'plus', label: string, next: number, enabled: boolean) => (
    <Touch
      role="button"
      aria-label={label}
      aria-disabled={!enabled}
      disabled={!enabled}
      onPress={() => onChange(next)}
      style={{ width: sizes.touchMin, height: sizes.touchMin, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, borderWidth: 1, borderColor: c['border-control'] }}
    >
      <Icon name={icon} color={enabled ? 'ink-900' : 'ink-500'} />
    </Touch>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
      {button('minus', `${t('c.pax')} -1`, value - 1, value > 1)}
      <Txt variant="body-strong" aria-live="polite">
        {t('c.pax.value', { n: value })}
      </Txt>
      {button('plus', `${t('c.pax')} +1`, value + 1, value < 9)}
    </View>
  );
}

interface CabinPaxProps {
  visible: boolean;
  cabin: Cabin;
  adults: number;
  onClose: () => void;
  onConfirm: (patch: { cabin: Cabin; adults: number }) => void;
}

/** C1b: cabin and passengers. 确定 applies both; closing the sheet keeps the old values. */
function CabinPaxSheet(props: CabinPaxProps) {
  // Re-mounting on open starts from the draft's current values.
  return props.visible ? <CabinPaxEditor {...props} /> : null;
}

function CabinPaxEditor({ cabin: initialCabin, adults: initialAdults, onClose, onConfirm }: CabinPaxProps) {
  const [cabin, setCabin] = useState(initialCabin);
  const [adults, setAdults] = useState(initialAdults);
  return (
    <Sheet visible title={t('c1b.title')} onClose={onClose} footer={<Button label={t('c1b.confirm')} onPress={() => onConfirm({ cabin, adults })} />}>
      <View style={{ gap: space[3] }}>
        <Txt variant="caption" color="ink-700">
          {t('c.cabin')}
        </Txt>
        <View role="radiogroup" aria-label={t('c.cabin')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {CABINS.map((c) => (
            <Chip key={c} label={cabinName(c)} selected={cabin === c} onPress={() => setCabin(c)} />
          ))}
        </View>
      </View>
      <View style={{ gap: space[3] }}>
        <Txt variant="caption" color="ink-700">
          {t('c.pax')}
        </Txt>
        <Stepper value={adults} onChange={setAdults} />
      </View>
    </Sheet>
  );
}

export default function CreateMonitor() {
  const router = useRouter();
  const client = useQueryClient();
  const session = useSession();
  const draft = useDraft();
  const [restored] = useState(() => hasContent(draftStore.get()) && !draftStore.get().prefilled);
  const [showRestored, setShowRestored] = useState(restored);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState<'busy' | 'failed' | null>(null);
  const [paxOpen, setPaxOpen] = useState(false);
  const monitors = useMonitors();
  const submitting = useRef(false);
  // F-16: no usable source. Known from the home list, or learned from the server's answer to a submit.
  const [refusedStopped, setRefusedStopped] = useState(false);
  const stopped = refusedStopped || monitors.query.data?.source?.state === 'stopped';

  const set = (patch: Partial<Draft>) => {
    draftStore.update(patch);
    setPanel(null);
    setErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k === 'departDate' ? 'depart' : k === 'returnDate' ? 'return' : k, undefined])) }));
  };
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // 在机场页、日期页填好的字段，回来时不再显示「请选择」的错误。
  const shownErrors: Partial<Record<FieldName, string>> = {
    ...errors,
    ...(draft.from && errors.from === t('c8.from') ? { from: undefined } : {}),
    ...(draft.to && errors.to === t('c8.to') ? { to: undefined } : {}),
    ...(draft.departDate && errors.depart === t('c8.date') ? { depart: undefined } : {}),
    ...(draft.returnDate && errors.return === t('c8.return') ? { return: undefined } : {}),
  };

  async function submit() {
    if (submitting.current) return;
    const found = check(draft);
    setErrors(found);
    const request = toRequest(draft);
    const token = session.data?.token;
    if (Object.keys(found).length || !request || !token) return;
    submitting.current = true;
    setBusy(true);
    setPanel(null);
    const key = draft.submitKey ?? newSubmitKey();
    draftStore.update({ submitKey: key });
    const outcome = await submitMonitor(token, key, request);
    submitting.current = false;
    setBusy(false);
    if (outcome.kind === 'unknown') {
      setPanel(outcome.error.code === 'network' ? { kind: 'offline' } : { kind: 'timeout', error: outcome.error });
      return; // keep the key: a retry must not create a second monitor (M-09)
    }
    draftStore.update({ submitKey: null });
    if (outcome.kind === 'created') {
      draftStore.clear();
      void client.invalidateQueries({ queryKey: ['monitors'] });
      router.replace({ pathname: '/created/[id]', params: { id: outcome.monitor.id } });
    } else if (outcome.kind === 'duplicate') {
      setUpdating(null);
      setPanel({ kind: 'duplicate', monitorId: outcome.monitorId });
      void client.invalidateQueries({ queryKey: ['monitors'] });
    }
    else if (outcome.kind === 'limit') setPanel({ kind: 'limit', max: outcome.max });
    else if (outcome.kind === 'stopped') {
      setRefusedStopped(true);
      void client.invalidateQueries({ queryKey: ['monitors'] });
    }
    else if (outcome.kind === 'refused') setPanel({ kind: 'refused', error: outcome.error });
    else {
      const next: Partial<Record<FieldName, string>> = {};
      for (const p of outcome.problems) {
        const [field, key2] = PROBLEM_FIELD[p] ?? ['depart', 'c8.date'];
        next[field] ??= t(key2 as 'c8.date');
      }
      setErrors(next);
    }
  }

  // C9: the monitor that already exists, and the condition this form asked for.
  const existing = panel?.kind === 'duplicate' ? monitors.query.data?.monitors.find((m) => m.id === panel.monitorId) : undefined;
  const wanted = toRequest(draft)?.condition;
  // P-TARGET-MIN: the existing monitor may already have a start price the new target falls below.
  const wantedTooLow = existing && wanted ? targetTooLow(wanted, existing.startPriceMinor, existing.query.currency) : null;
  const openExisting = (id: string) => router.replace({ pathname: '/monitor/[id]', params: { id } });
  async function applyNewCondition(id: string, condition: ConditionInput) {
    const token = session.data?.token;
    if (!token) return;
    setUpdating('busy');
    try {
      await changeCondition(token, id, condition);
      draftStore.clear();
      void client.invalidateQueries({ queryKey: ['monitors'] });
      void client.invalidateQueries({ queryKey: ['monitor', id] });
      openExisting(id);
    } catch {
      setUpdating('failed');
    }
  }

  let banner = null;
  if (panel?.kind === 'duplicate') {
    banner = (
      <>
        <Banner kind="info" icon="info" title={t('c9.title')} body={t('c9.body')} actionLabel={t('c9.view')} onAction={() => openExisting(panel.monitorId)} />
        {existing ? <MonitorCard {...cardProps(existing, monitors.query.dataUpdatedAt, () => openExisting(existing.id))} /> : null}
        {existing && wanted && !sameCondition(existing.condition, wanted) && existing.status !== 'ended' ? (
          wantedTooLow ? (
            <Txt variant="caption" color="ink-700">
              {wantedTooLow}
            </Txt>
          ) : (
            <Button
              variant="secondary"
              label={t('c9.update', { target: conditionShort(wanted, existing.query.currency) })}
              busy={updating === 'busy'}
              onPress={() => void applyNewCondition(existing.id, wanted)}
            />
          )
        ) : null}
        {updating === 'failed' ? (
          <Txt variant="caption" color="danger" aria-live="polite">
            {t('c9.failed')}
          </Txt>
        ) : null}
      </>
    );
  } else if (panel?.kind === 'limit') {
    banner = (
      <Banner kind="warn" title={t('c12.title', { limit: panel.max })} body={t('c12.body')} actionLabel={t('c12.manage')} onAction={() => router.replace('/')} />
    );
  } else if (panel?.kind === 'offline') {
    banner = <Banner kind="offline" title={t('common.offline.title')} body={t('c13.banner.body')} />;
  } else if (panel?.kind === 'timeout') {
    banner = <Banner kind="danger" title={t('c14.timeout.title')} body={t('c14.timeout.body')} actionLabel={t('common.retry')} onAction={() => void submit()} />;
  } else if (panel?.kind === 'refused') {
    banner = (
      <Banner
        kind="danger"
        title={t('c14.title')}
        body={t('c14.body', { errorCode: errorNumber('CR', panel.error) })}
        actionLabel={t('common.retry')}
        onAction={() => void submit()}
      />
    );
  }

  if (stopped) {
    // C1c: no form; whatever route was brought here stays in the draft (M-08).
    return (
      <Screen header={<NavBar kind="close" title={t('c.nav')} onLeave={leave} />} center>
        <StateBlock icon="warning" title={t('c1c.title')} body={t('c1c.body', { source: monitors.query.data?.source?.name || t('common.source.placeholder') })} />
      </Screen>
    );
  }

  const place = (a: Draft['from']) => (a ? `${a.city} · ${a.iata}` : t('c.pick'));
  const target = draft.condition === 'target';

  return (
    <Screen
      header={<NavBar kind="close" title={t('c.nav')} onLeave={leave} />}
      footer={<Button label={panel?.kind === 'offline' ? t('c13.submit') : t('c.submit')} busy={busy} disabled={busy || panel?.kind === 'limit'} onPress={() => void submit()} />}
      gap={space[5]}
    >
      {showRestored ? (
        <Banner
          kind="info"
          title={t('c.draft.restored')}
          actionLabel={t('c.draft.clear')}
          onAction={() => {
            draftStore.clear();
            setErrors({});
            setShowRestored(false);
          }}
        />
      ) : null}
      {banner}
      <View role="radiogroup" style={{ flexDirection: 'row', gap: space[3] }}>
        <Chip label={t('c.trip.oneway')} selected={draft.trip === 'oneway'} onPress={() => set({ trip: 'oneway', returnDate: null })} />
        <Chip label={t('c.trip.round')} selected={draft.trip === 'round'} onPress={() => set({ trip: 'round' })} />
      </View>
      <View style={{ gap: space[2] }}>
        <Group>
          <ListRow icon="takeoff" title={place(draft.from)} sub={t('c.from')} onPress={() => router.push({ pathname: '/airport', params: { field: 'from' } })} />
          <ListRow icon="landing" title={place(draft.to)} sub={t('c.to')} onPress={() => router.push({ pathname: '/airport', params: { field: 'to' } })} />
        </Group>
        <FieldError text={shownErrors.from} />
        <FieldError text={shownErrors.to} />
        <Button variant="ghost" size="md" icon="swap" label={t('c.swap')} onPress={() => set({ from: draft.to, to: draft.from })} style={{ alignSelf: 'flex-start' }} />
      </View>
      <View style={{ gap: space[2] }}>
        <Group>
          <ListRow
            icon="calendar"
            title={t('c.date')}
            value={draft.departDate ? formatDay(draft.departDate) : t('c.pick')}
            onPress={() => router.push({ pathname: '/date', params: { field: 'depart' } })}
          />
          {draft.trip === 'round' ? (
            <ListRow
              icon="calendar"
              title={t('c.return')}
              value={draft.returnDate ? formatDay(draft.returnDate) : t('c.pick')}
              onPress={() => router.push({ pathname: '/date', params: { field: 'return' } })}
            />
          ) : null}
          <ListRow icon="economy" title={t('c.cabin')} value={cabinName(draft.cabin)} onPress={() => setPaxOpen(true)} />
          <ListRow icon="user" title={t('c.pax')} value={t('c.pax.value', { n: draft.adults })} onPress={() => setPaxOpen(true)} />
        </Group>
        <FieldError text={shownErrors.depart} />
        <FieldError text={shownErrors.return} />
      </View>
      <View style={{ gap: space[3] }}>
        <Txt variant="caption" color="ink-700">
          {t('c.when')}
        </Txt>
        <View role="radiogroup" aria-label={t('c.when')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {CONDITION_TYPES.map((type) => (
            <Chip key={type} label={t(`c.cond.${type}`)} selected={draft.condition === type} onPress={() => set({ condition: type })} />
          ))}
        </View>
        {target ? (
          <Field
            label={t('c.target.label')}
            value={draft.target}
            onChangeText={(text) => set({ target: text })}
            unit={CURRENCY}
            help={t('c.realert')}
            error={shownErrors.target}
            numeric
            keyboardType="decimal-pad"
            maxLength={9}
          />
        ) : draft.condition === 'drop' ? (
          <Field
            label={t('c.drop.label')}
            value={draft.drop}
            onChangeText={(text) => set({ drop: text })}
            unit="%"
            help={t('c.drop.help')}
            error={shownErrors.drop}
            numeric
            keyboardType="number-pad"
            maxLength={2}
          />
        ) : (
          <Txt variant="caption" color="ink-500">
            {t('c.any.help')}
          </Txt>
        )}
      </View>
      {draft.departDate && draft.from ? (
        <Banner
          kind="info"
          icon="clock"
          title={t('c.expiry.title', { date: formatDay(draft.departDate) })}
          body={t('c.expiry.body', { city: draft.from.city })}
        />
      ) : null}
      <CabinPaxSheet
        visible={paxOpen}
        cabin={draft.cabin}
        adults={draft.adults}
        onClose={() => setPaxOpen(false)}
        onConfirm={(next) => {
          // 没改就不动草稿：改动会换掉提交键（M-09），也会收起 C9–C14 的提示。
          if (next.cabin !== draft.cabin || next.adults !== draft.adults) set(next);
          setPaxOpen(false);
        }}
      />
    </Screen>
  );
}
