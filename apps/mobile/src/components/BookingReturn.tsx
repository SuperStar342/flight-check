// J-04：跳转去预订后，P-RETURN（24 小时）内回到 App，就打开那条监测问一次「订好了吗」（D17）。
// App 被系统回收后重新打开也算回来（flows.md）；问过一次就忘掉这次跳转。
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { takeReturn } from '@/lib/booking';

export function BookingReturn() {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      const id = takeReturn();
      if (id) router.navigate({ pathname: '/monitor/[id]', params: { id, ask: 'booked' } });
    };
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, [router]);
  return null;
}
