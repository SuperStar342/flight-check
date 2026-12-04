// E8 为什么没有再提醒：列出上次提醒之后被抑制的变动与原因（A-02）。
import { space, t } from '@flightcheck/design';
import { DEFAULT_ALERT_PARAMS } from '@flightcheck/domain';
import { View } from 'react-native';
import { absTime, price } from '@/lib/format';
import { useMonitor, type MonitorDetail } from '@/lib/monitors';
import type { AlertView } from '@/lib/alerts';
import { alertPrice } from '@/lib/alerts';
import { Button } from './Button';
import { Group } from './Group';
import { Sheet } from './Sheet';
import { SkeletonCard } from './SkeletonCard';
import { Txt } from './Txt';

type Suppressed = NonNullable<MonitorDetail['suppressed']>[number];

const pctText = (a: number, b: number) => `${(Math.round((Math.abs(a - b) / b) * 1000) / 10).toString()}%`;

export function reasonText(s: Suppressed, lastMinor: number): string {
  if (s.reason === 'cooldown') return t('e8.reason.cooldown');
  const change = Math.abs(s.priceMinor - lastMinor) / lastMinor;
  if (change * 100 < DEFAULT_ALERT_PARAMS.flatPercent) return t('e8.reason.flat', { dir: t(s.priceMinor < lastMinor ? 'e.dir.lower' : 'e.dir.higher'), pct: pctText(s.priceMinor, lastMinor) });
  if (s.priceMinor < lastMinor) return t('e8.reason.notLow', { pct: pctText(s.priceMinor, lastMinor) });
  return t('e8.reason.higher', { pct: pctText(s.priceMinor, lastMinor) });
}

export function WhySheet({ alert, onClose }: { alert: AlertView | null; onClose: () => void }) {
  const { query } = useMonitor(alert?.monitorId ?? '');
  const detail = query.data;
  const cur = alert?.currency ?? 'CNY';
  const last = detail?.monitor.alerting?.last?.priceMinor ?? (alert ? alertPrice(alert) : null);
  const rows = detail?.suppressed ?? [];
  return (
    <Sheet visible={alert !== null} title={t('e8.title')} onClose={onClose} footer={<Button label={t('common.ok')} onPress={onClose} />}>
      {alert ? (
        <>
          <Txt color="ink-700">{t('e8.body', { absTime: absTime(Date.parse(alert.delivery?.sentAt ?? alert.createdAt)) })}</Txt>
          {!detail && !query.isError ? <SkeletonCard /> : null}
          {detail && rows.length === 0 ? <Txt color="ink-500">{t('e8.empty')}</Txt> : null}
          {rows.length && last ? (
            <Group>
              {rows.map((s) => (
                <View key={s.at} style={{ gap: space[1], padding: space[4] }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3] }}>
                    <Txt variant="caption" color="ink-500">
                      {absTime(Date.parse(s.at))}
                    </Txt>
                    <Txt variant="price-md">{price(s.priceMinor, cur)}</Txt>
                  </View>
                  <Txt variant="caption" color="ink-700">
                    {reasonText(s, last)}
                  </Txt>
                </View>
              ))}
            </Group>
          ) : null}
          <Txt variant="caption" color="ink-500">
            {t('e8.rule')}
          </Txt>
        </>
      ) : null}
    </Sheet>
  );
}
