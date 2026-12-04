// D17 回来 · 订好了吗：跳转后回到 App 问一次（J-04）。实付价格选填、默认留空（R-22），只给自己看（J-05）。
// 订好了就结束监测（M-07）；「不再询问」按监测记住。
import { space, t } from '@flightcheck/design';
import { useState } from 'react';
import { View } from 'react-native';
import { markBooked, stopAsking } from '@/lib/booking';
import { parseTarget } from '@/lib/condition';
import type { Monitor } from '@/lib/monitors';
import { Button } from './Button';
import { Field } from './Field';
import { Sheet } from './Sheet';
import { Txt } from './Txt';

export interface BookedSheetProps {
  monitor: Monitor;
  token: string | undefined;
  visible: boolean;
  onClose: () => void;
  /** Ended as booked: the caller goes to the ended list (B9). */
  onBooked: () => void;
}

export function BookedSheet(props: BookedSheetProps) {
  return props.visible ? <Ask {...props} /> : null;
}

function Ask({ monitor: m, token, onClose, onBooked }: BookedSheetProps) {
  const cur = m.query.currency;
  const [paid, setPaid] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<'yes' | 'never' | null>(null);

  async function run(kind: 'yes' | 'never', task: () => Promise<unknown>, done: () => void) {
    if (!token) return;
    setBusy(kind);
    setFailed(false);
    try {
      await task();
      done();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  function yes() {
    const text = paid.trim();
    const minor = text === '' ? null : parseTarget(text, cur);
    if (text !== '' && minor === null) return setInvalid(true);
    void run('yes', () => markBooked(token ?? '', m.id, minor), onBooked);
  }

  return (
    <Sheet
      visible
      title={t('d17.title')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('d17.yes')} busy={busy === 'yes'} disabled={busy === 'never'} onPress={yes} />
          <Button variant="secondary" label={t('d17.no')} disabled={busy !== null} onPress={onClose} />
          <Button variant="ghost" label={t('d17.never')} busy={busy === 'never'} disabled={busy === 'yes'} onPress={() => void run('never', () => stopAsking(token ?? '', m.id), onClose)} />
        </>
      }
    >
      <Txt color="ink-700">{t('d17.body')}</Txt>
      <View style={{ gap: space[2] }}>
        <Field
          label={t('d17.field')}
          value={paid}
          onChangeText={(v) => {
            setPaid(v);
            setInvalid(false);
          }}
          unit={cur}
          help={t('d17.help')}
          error={invalid ? t('d17.invalid') : undefined}
          numeric
          keyboardType="decimal-pad"
          maxLength={10}
        />
      </View>
      {failed ? (
        <Txt variant="caption" color="danger" aria-live="polite">
          {t('d17.failed')}
        </Txt>
      ) : null}
    </Sheet>
  );
}
