import { colors, type ColorToken, type ThemeName } from '@flightcheck/design';
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { prefs } from '@/lib/prefs';

const KEY = 'theme.mode';

export type ThemeMode = 'system' | ThemeName;

interface Theme {
  readonly name: ThemeName;
  readonly mode: ThemeMode;
  readonly c: Readonly<Record<ColorToken, string>>;
  setMode(mode: ThemeMode): void;
}

const Context = createContext<Theme>({ name: 'light', mode: 'system', c: colors.light, setMode: () => undefined });

const isMode = (v: string | null): v is ThemeMode => v === 'system' || v === 'light' || v === 'dark';

export function ThemeProvider({ children, force }: { children: ReactNode; force?: ThemeName | undefined }) {
  const scheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(() => {
    const saved = prefs.get(KEY);
    return isMode(saved) ? saved : 'system';
  });
  const setMode = useCallback((next: ThemeMode) => {
    prefs.set(KEY, next);
    setModeState(next);
  }, []);
  const name: ThemeName = force ?? (mode === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : mode);
  const value = useMemo(() => ({ name, mode, setMode, c: colors[name] }), [name, mode, setMode]);
  return <Context value={value}>{children}</Context>;
}

export const useTheme = () => use(Context);
