import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { toTimestamp, type ViewClock } from '../domain/index.ts';
import { localZone } from './zone.ts';

/** The current moment, in both forms the UI needs: a local Date and the domain's view clock. */
export type Clock = { readonly now: Date; readonly view: ViewClock };

const endOfLocalDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

const clockAt = (now: Date): Clock => ({
  now,
  view: { now: toTimestamp(now), horizon: toTimestamp(endOfLocalDay(now)), zone: localZone },
});

const TICK_MS = 30_000;

const ClockContext = createContext<Clock | null>(null);

/** Ticks every 30 seconds, so "now" highlights and countdowns stay current without a reload. */
export const ClockProvider = ({ children }: { children: ReactNode }) => {
  const [clock, setClock] = useState(() => clockAt(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setClock(clockAt(new Date())), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>;
};

export const useClock = (): Clock => {
  const clock = useContext(ClockContext);
  if (clock === null) throw new Error('ClockProvider is missing');
  return clock;
};
