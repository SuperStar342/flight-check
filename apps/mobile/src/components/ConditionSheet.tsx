// D19 提醒条件 · 编辑：三选一，跌幅按监测起始价实时换算；保存后是新的条件版本（A-13）。
import { space, t } from '@flightcheck/design';
import { CONDITION_TYPES } from '@flightcheck/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { changeCondition, type Monitor } from '@/lib/monitors';
import { dropPrice, formOf, parseDrop, readCondition, sameCondition, type ConditionForm } from '@/lib/condition';
import { price } from '@/lib/format';
import { Banner } from './Banner';
import { Button } from './Button';
import { Chip } from './Chip';
import { Field } from './Field';
import { Sheet } from './Sheet';
import { Txt } from './Txt';

export interface ConditionSheetProps {
  monitor: Monitor;
  token: string | undefined;
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ConditionSheet(props: ConditionSheetProps) {
  // Re-mounting on open starts from the monitor's current condition.
  return props.visible ? <Editor {...props} /> : null;
}

function Editor({ monitor: m, token, onClose, onSaved }: ConditionSheetProps) {
  const cur = m.query.currency;
  const [form, setForm] = useState<ConditionForm>(() => formOf(m.condition, cur));
  const [error, setError] = useState<{ field: 'target' | 'drop'; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<ConditionForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
    setFailed(false);
  };
  const base = m.startPriceMinor;
  const drop = parseDrop(form.drop);

  async function save() {
    const read = readCondition(form, cur, base);
    if ('error' in read) return setError(read.error);
    if (sameCondition(read.condition, m.condition)) return onClose();
    if (!token) return;
    setBusy(true);
    try {
      await changeCondition(token, m.id, read.condition);
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible title={t('d19.title')} onClose={onClose} footer={<Button label={t('common.save')} busy={busy} onPress={() => void save()} />}>
      <View role="radiogroup" aria-label={t('d19.title')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
        {CONDITION_TYPES.map((type) => (
          <Chip key={type} label={t(`c.cond.${type}`)} selected={form.type === type} onPress={() => set({ type })} />
        ))}
      </View>
      {form.type === 'target' ? (
        <Field
          label={t('c.target.label')}
          value={form.target}
          onChangeText={(target) => set({ target })}
          unit={cur}
          help={t('c.realert')}
          error={error?.field === 'target' ? error.text : undefined}
          numeric
          keyboardType="decimal-pad"
          maxLength={9}
        />
      ) : form.type === 'drop' ? (
        <Field
          label={t('d19.drop.label')}
          value={form.drop}
          onChangeText={(text) => set({ drop: text })}
          unit="%"
          help={base !== null && drop !== null ? t('d19.drop.help', { base: price(base, cur), price: price(dropPrice(base, drop), cur) }) : base === null ? t('d19.noBase') : t('c.drop.help')}
          error={error?.field === 'drop' ? error.text : undefined}
          numeric
          keyboardType="number-pad"
          maxLength={2}
        />
      ) : (
        <Txt variant="caption" color="ink-500">
          {t('c.any.help')}
        </Txt>
      )}
      <Banner kind="info" icon="info" title={t('d19.merge.title')} body={t('d19.merge.body')} />
      {failed ? (
        <Txt variant="caption" color="danger" aria-live="polite">
          {t('d19.failed')}
        </Txt>
      ) : null}
    </Sheet>
  );
}
