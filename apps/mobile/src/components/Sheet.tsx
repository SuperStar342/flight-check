// 底部面板（D19、E8、F7 时段）：点遮罩或系统返回键关闭。
import { radius, sizes, space, t } from '@flightcheck/design';
import type { ReactNode } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/theme';
import { Touch } from './Touch';
import { Txt } from './Txt';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function Sheet({ visible, title, onClose, children, footer }: SheetProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Touch role="button" aria-label={t('common.close')} onPress={onClose} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.scrim }}>
          <View />
        </Touch>
        <View
          role="dialog"
          aria-modal
          aria-label={title}
          style={{
            maxHeight: '88%',
            borderTopLeftRadius: radius.lg,
            borderTopRightRadius: radius.lg,
            backgroundColor: c['surface-100'],
            paddingBottom: space[5] + insets.bottom,
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: space[3] }}>
            <View style={{ width: 36, height: 4, borderRadius: radius.full, backgroundColor: c['border-control'] }} />
          </View>
          <Txt variant="heading" role="heading" style={{ paddingHorizontal: sizes.gutter, paddingTop: space[4] }}>
            {title}
          </Txt>
          <ScrollView contentContainerStyle={{ gap: space[4], paddingHorizontal: sizes.gutter, paddingVertical: space[4] }}>{children}</ScrollView>
          {footer ? <View style={{ gap: space[3], paddingHorizontal: sizes.gutter }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}
