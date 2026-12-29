import { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import type { useDatabaseSetup } from '@/hooks/useDatabaseSetup';

/** Refresh after returning from an edit, and discard late responses for other periods. */
export function useReportData<T>(
  setup: ReturnType<typeof useDatabaseSetup>, load: () => Promise<T>,
) {
  const { error, isReady, retry } = setup;
  const focused = useIsFocused();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; data?: T; failed: boolean }>();
  useEffect(() => {
    if (!isReady || !focused) return;
    let active = true;
    load().then(data => {
      if (active) setResult({ load, data, failed: false });
    }).catch(() => {
      if (active) setResult({ load, failed: true });
    });
    return () => { active = false; };
  }, [isReady, focused, load, attempt]);
  return {
    data: result?.load === load ? result.data : undefined,
    failed: !!error || (result?.load === load && result.failed),
    reload: () => {
      if (error) void retry();
      else {
        if (result?.failed) setResult(undefined);
        setAttempt(a => a + 1);
      }
    },
  };
}
