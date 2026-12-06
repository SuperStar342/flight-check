// A10 强制升级（V-01、V-03 至 V-06）：服务端说这个版本过低后盖住所有页面，没有关闭；Android 返回键退出 App。
// 启动时问一次服务端；问不到且本机没记过就不拦（V-04）。推送照常送达，点开也停在这里（V-05）。
import { t } from '@flightcheck/design';
import { useEffect } from 'react';
import { BackHandler, Linking, Modal } from 'react-native';
import { api } from '@/lib/api';
import { APP_VERSION, useTooOld, type TooOld } from '@/lib/version';
import { Button } from './Button';
import { Screen } from './Screen';
import { StateBlock } from './StateBlock';
import { Txt } from './Txt';

export function UpgradeScreen({ verdict }: { verdict: TooOld }) {
  return (
    <Screen
      center
      footer={<Button label={t('a10.update')} external disabled={!verdict.storeUrl} onPress={() => void Linking.openURL(verdict.storeUrl)} />}
    >
      <StateBlock icon="warning" title={t('a10.title')} body={t('a10.body')} />
      <Txt variant="caption" color="ink-500" align="center">
        {t('a10.version', { current: APP_VERSION, min: verdict.minVersion })}
      </Txt>
    </Screen>
  );
}

/** `ask`: the privacy notice has been seen, so the launch check may go out (U-05). */
export function UpgradeGate({ ask }: { ask: boolean }) {
  const verdict = useTooOld();
  useEffect(() => {
    // A 426 answer is recorded by api(); any other failure (offline) changes nothing.
    if (ask && !verdict) void api('/v1/version').catch(() => undefined);
    // Once per launch: later requests carry the version too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  if (!verdict) return null;
  return (
    <Modal visible transparent={false} animationType="none" statusBarTranslucent onRequestClose={() => BackHandler.exitApp()}>
      <UpgradeScreen verdict={verdict} />
    </Modal>
  );
}
