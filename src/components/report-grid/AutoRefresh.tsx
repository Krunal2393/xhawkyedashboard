import { useEffect, useRef } from 'react';
import { useStoredState } from '../../hooks/useStoredState';

const OPTIONS = [
  { seconds: 0, label: 'Off' },
  { seconds: 15, label: '15 sec' },
  { seconds: 30, label: '30 sec' },
  { seconds: 60, label: '1 min' },
  { seconds: 300, label: '5 min' },
];

interface AutoRefreshProps {
  /** Reloads the screen's data. Called on the chosen interval. */
  onRefresh: () => void;
  /** True while a request is running; the timer waits for it instead of piling up requests. */
  busy: boolean;
  /** ISO time of the data on screen. */
  updatedAt: string | null;
}

/**
 * "Auto refresh" picker with the time of the data on screen. The interval is
 * one setting for the whole app and is remembered. Nothing is fetched while
 * the browser tab is in the background.
 */
export function AutoRefresh({ onRefresh, busy, updatedAt }: AutoRefreshProps) {
  const [seconds, setSeconds] = useStoredState<number>('hawkeye-refresh-seconds', 0);
  // The timer reads the latest values without restarting on every render.
  const latest = useRef({ onRefresh, busy });
  latest.current = { onRefresh, busy };

  useEffect(() => {
    if (!seconds) return;
    const timer = window.setInterval(() => {
      if (document.hidden || latest.current.busy) return;
      latest.current.onRefresh();
    }, seconds * 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);

  return (
    <>
      {updatedAt && (
        <span className="pm-updated" aria-live="off">
          Updated {new Date(updatedAt).toLocaleTimeString('en-IN')}
        </span>
      )}
      <label className={seconds ? 'pg-select is-active' : 'pg-select'}>
        <span className="pg-select__label">Auto refresh</span>
        <select value={seconds} onChange={(event) => setSeconds(Number(event.target.value))}>
          {OPTIONS.map((option) => (
            <option key={option.seconds} value={option.seconds}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
