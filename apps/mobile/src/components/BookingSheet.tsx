// 去预订：D14 选择去处、D15 价格已过期、D16 打不开。规则 J-01 至 J-03、F-08、R-24。
// 预订在对方页面完成，FlightCheck 不收款、不读订单（J-05）。
import { t } from '@flightcheck/design';
import { useState } from 'react';
import { bookingChoices, rememberHandoff, routeText, type BookingPlace } from '@/lib/booking';
import { price, relTime } from '@/lib/format';
import { copyText, openExternal } from '@/lib/handoff';
import type { MonitorDetail } from '@/lib/monitors';
import { Button } from './Button';
import { Group } from './Group';
import { ListRow } from './ListRow';
import { Sheet } from './Sheet';
import { Txt } from './Txt';

export type BookingStep = 'choose' | 'stale' | 'failed';

export interface BookingSheetProps {
  detail: MonitorDetail;
  /** Where the sheet opens; null keeps it closed. */
  step: BookingStep | null;
  now: number;
  onClose: () => void;
  /** D15 "refresh price": back to D1, which refreshes. */
  onRefresh: () => void;
  /** D16 copied (or failed to): the page shows the toast. */
  onCopied: (ok: boolean) => void;
}

export function BookingSheet(props: BookingSheetProps) {
  // Re-mounting on open starts from the requested step.
  return props.step ? <Steps {...props} step={props.step} /> : null;
}

function Steps({ detail, step: first, now, onClose, onRefresh, onCopied }: BookingSheetProps & { step: BookingStep }) {
  const [step, setStep] = useState<BookingStep>(first);
  const m = detail.monitor;
  const { source, others } = bookingChoices(detail);
  const cur = m.query.currency;
  const priceTime = m.price ? Date.parse(m.price.priceTime) : null;
  const age = priceTime !== null ? relTime(priceTime, now) : '';

  async function go(place: BookingPlace) {
    if (await openExternal(place.url)) {
      rememberHandoff(m.id);
      onClose();
    } else {
      setStep('failed');
    }
  }

  async function copy() {
    onCopied(await copyText(routeText(m)));
    onClose();
  }

  if (step === 'stale') {
    return (
      <Sheet
        visible
        title={t('d15.title', { relTime: age })}
        onClose={onClose}
        footer={
          <>
            <Button label={t('d15.refresh')} icon="refresh" onPress={onRefresh} />
            <Button variant="secondary" label={t('d15.go')} onPress={() => setStep('choose')} />
          </>
        }
      >
        <Txt color="ink-700">{t('d15.body')}</Txt>
      </Sheet>
    );
  }

  if (step === 'failed') {
    return (
      <Sheet
        visible
        title={t('d16.title')}
        onClose={onClose}
        footer={
          <>
            <Button label={t('d.book.copy')} onPress={() => void copy()} />
            {source || others.length ? <Button variant="secondary" label={t('d16.other')} onPress={() => setStep('choose')} /> : null}
          </>
        }
      >
        <Txt color="ink-700">{t('d16.body')}</Txt>
      </Sheet>
    );
  }

  const shown = m.price && m.health.state !== 'noresult' ? price(m.price.amountMinor, cur) : null;
  const body = !shown ? null : m.source.kind === 'cached' ? t('d14.body.cached', { price: shown, relTime: age }) : t('d14.body', { price: shown });
  return (
    <Sheet visible title={t('d14.title')} onClose={onClose}>
      {body ? <Txt color="ink-700">{body}</Txt> : null}
      {source ? (
        <Group>
          <ListRow title={source.name} sub={t('d14.source.sub', { relTime: age })} external onPress={() => void go(source)} />
        </Group>
      ) : null}
      {others.length ? (
        <Group>
          {others.map((o) => (
            <ListRow key={o.id} title={o.name} sub={t('d14.others')} external onPress={() => void go(o)} />
          ))}
        </Group>
      ) : null}
    </Sheet>
  );
}
