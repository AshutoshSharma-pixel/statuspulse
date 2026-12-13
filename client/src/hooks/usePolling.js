import { useEffect, useRef } from 'react';

/**
 * Calls `callback` immediately and then every `ms` milliseconds while the tab is visible.
 * Polling keeps the dashboard fresh without WebSockets (see "Known limitations" in the README).
 */
export default function usePolling(callback, ms, deps = []) {
  const saved = useRef(callback);
  saved.current = callback;

  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (!cancelled && !document.hidden) saved.current();
    };
    run();
    const id = setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps]);
}
