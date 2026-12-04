// 去预订：打开外部页面（D14），打不开时复制航线信息（D16、J-03）。网页预览用 handoff.web.ts。
import * as Clipboard from 'expo-clipboard';
import { Linking } from 'react-native';

/** Opens a booking page outside the app; false when nothing could open it (J-03 → D16). */
export async function openExternal(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

/** Writes the route text to the clipboard; never reads it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    return await Clipboard.setStringAsync(text);
  } catch {
    return false;
  }
}
