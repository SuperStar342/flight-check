import { t } from '@flightcheck/design';
import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TabBar, TabItem } from '@/components/TabBar';
import { useAlerts } from '@/lib/alerts';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const unread = useAlerts().query.data?.unread ?? 0;
  return (
    <Tabs>
      <TabSlot />
      <TabList asChild>
        <TabBar bottomInset={insets.bottom}>
          <TabTrigger name="index" href="/" asChild>
            <TabItem icon="plane" label={t('tab.monitors')} />
          </TabTrigger>
          <TabTrigger name="alerts" href="/alerts" asChild>
            <TabItem icon="alert" label={t('tab.alerts')} badge={unread} />
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild>
            <TabItem icon="settings" label={t('tab.settings')} />
          </TabTrigger>
        </TabBar>
      </TabList>
    </Tabs>
  );
}
