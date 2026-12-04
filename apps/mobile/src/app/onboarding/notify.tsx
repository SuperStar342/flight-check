// A3 通知预授权：先说明什么时候通知，再弹系统授权框（A-09）。拒绝后由 B7 承接。
// 不发任何网络请求（U-05）。系统不再允许弹框时（Android 12 及以下、已拒绝过）跳过本屏。
import { radius, space, t } from '@flightcheck/design';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { NavBar } from '@/components/NavBar';
import { Screen } from '@/components/Screen';
import { StepDots } from '@/components/StepDots';
import { Txt } from '@/components/Txt';
import { minuteText, quietStore } from '@/lib/alerts';
import { askPermission } from '@/lib/notify';
import { useOnboarding } from '@/lib/onboarding';
import { useRouter } from 'expo-router';
import { useTheme } from '@/theme/theme';

function SampleNotification() {
  const { c } = useTheme();
  return (
    <View
      aria-hidden
      style={{ gap: space[2], padding: space[4], borderRadius: radius.lg, borderWidth: 1, borderColor: c['border-subtle'], backgroundColor: c['surface-200'] }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name="plane" size={16} color="brand-primary" />
        <Txt variant="caption" color="ink-500">
          FlightCheck
        </Txt>
      </View>
      <Txt variant="body-strong">{t('push.target.title', { fromCity: '上海', toCity: '东京', price: '¥1,980' })}</Txt>
      <Txt variant="caption" color="ink-700">
        {t('push.target.body', { date: '1月20日周三', target: '¥2,000', absTime: '1/8 09:38', source: t('common.source.placeholder') })}
      </Txt>
    </View>
  );
}

export default function NotifyPrompt() {
  const router = useRouter();
  const client = useQueryClient();
  const { finish } = useOnboarding();
  const [busy, setBusy] = useState(false);
  const quiet = quietStore.get().range;
  const allow = async () => {
    setBusy(true);
    try {
      await askPermission();
    } finally {
      void client.invalidateQueries({ queryKey: ['notify-permission'] });
      finish();
    }
  };
  return (
    <Screen
      gap={space[7]}
      header={<NavBar kind="back" title="" onLeave={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/source'))} />}
      footer={
        <>
          <StepDots count={3} index={2} />
          <Button label={t('a3.allow')} busy={busy} onPress={() => void allow()} />
          <Button variant="ghost" label={t('a3.later')} onPress={finish} />
        </>
      }
    >
      <SampleNotification />
      <View style={{ gap: space[3] }}>
        <Txt variant="display-md" role="heading">
          {t('a3.title')}
        </Txt>
        <Txt color="ink-700">{t('a3.body', { quietStart: minuteText(quiet.startMinute), quietEnd: minuteText(quiet.endMinute) })}</Txt>
      </View>
    </Screen>
  );
}
