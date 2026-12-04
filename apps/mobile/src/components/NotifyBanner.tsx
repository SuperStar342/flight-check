// A-09：系统通知关闭时的提示条（B7、C16、D8、E6、F6、F8）。
import { t } from '@flightcheck/design';
import { useNotifyStatus } from '@/lib/alerts';
import { openSystemSettings } from '@/lib/notify';
import { Banner } from './Banner';

export function NotifyBanner({ title, body }: { title: string; body?: string }) {
  const status = useNotifyStatus();
  if (status !== 'denied') return null;
  return <Banner kind="warn" icon="alert-off" title={title} {...(body ? { body } : {})} actionLabel={t('common.openSettings')} onAction={openSystemSettings} />;
}
