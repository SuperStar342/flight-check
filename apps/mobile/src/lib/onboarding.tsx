import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react';
import { prefs } from './prefs';

const KEY = 'onboarding.done';

interface Onboarding {
  readonly done: boolean;
  finish(): void;
}

const Context = createContext<Onboarding>({ done: false, finish: () => undefined });

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [done, setDone] = useState(() => prefs.get(KEY) === '1');
  const finish = useCallback(() => {
    prefs.set(KEY, '1');
    setDone(true);
  }, []);
  const value = useMemo(() => ({ done, finish }), [done, finish]);
  return <Context value={value}>{children}</Context>;
}

export const useOnboarding = () => use(Context);
