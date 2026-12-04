// A-09：通知没开时的提示条（B7、C16、D8、E6、F6、F8）。
// 系统还能弹授权框时（从没问过，或 Android 只拒绝过一次），按钮直接弹框；否则去系统设置。
import { t } from '@flightcheck/design';
import { useQueryClient } from '@tanstack/react-query';
import { useNotifyPermission } from '@/lib/alerts';
import { askPermission, openSystemSettings } from '@/lib/notify';
import { Banner } from './Banner';

/** Notifications are off and the user can do something about it. */
export function useNotifyBlocked() {
  const client = useQueryClient();
  const state = useNotifyPermission().data;
  const blocked = state?.status === 'denied' || state?.status === 'undetermined';
  const canAsk = state?.canAsk === true;
  const act = () => {
    if (!canAsk) return openSystemSettings();
    void askPermission().finally(() => client.invalidateQueries({ queryKey: ['notify-permission'] }));
  };
  return { blocked, label: t(canAsk ? 'a3.allow' : 'common.openSettings'), act };
}

export function NotifyBanner({ title, body, onDismiss }: { title: string; body?: string; onDismiss?: () => void }) {
  const { blocked, label, act } = useNotifyBlocked();
  if (!blocked) return null;
  return <Banner kind="warn" icon="alert-off" title={title} {...(body ? { body } : {})} actionLabel={label} onAction={act} {...(onDismiss ? { onDismiss } : {})} />;
}
