import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { useWebServer } from './useWebServer';

const DEFAULT_BACKGROUND_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

export interface WebServerLifecycleOptions {
  backgroundTimeoutMs?: number;
}

/**
 * Auto-stops the embedded web server when the app has been backgrounded for
 * longer than `backgroundTimeoutMs`. Only the user can restart sharing.
 */
export function useWebServerLifecycle(options: WebServerLifecycleOptions = {}) {
  const { backgroundTimeoutMs = DEFAULT_BACKGROUND_TIMEOUT_MS } = options;
  const { stop, isAvailable } = useWebServer();
  const appState = useRef<AppStateStatus>(AppState.currentState);
  const backgroundAt = useRef<number | null>(null);
  const backgroundTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android' || !isAvailable) return;

    const handleAppStateChange = (nextState: AppStateStatus) => {
      const previous = appState.current;
      appState.current = nextState;

      if (previous === 'active' && nextState.match(/inactive|background/)) {
        backgroundAt.current = Date.now();
        backgroundTimer.current = setTimeout(() => {
          stop().catch(() => console.warn('关闭 Web 模式失败'));
        }, backgroundTimeoutMs);
      }

      if (nextState === 'active' && previous.match(/inactive|background/)) {
        // Coming back to foreground.
        if (backgroundTimer.current) {
          clearTimeout(backgroundTimer.current);
          backgroundTimer.current = null;
        }
        if (backgroundAt.current && Date.now() - backgroundAt.current >= backgroundTimeoutMs) {
          stop().catch(() => console.warn('关闭 Web 模式失败'));
        }
        backgroundAt.current = null;
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
      if (backgroundTimer.current) {
        clearTimeout(backgroundTimer.current);
        backgroundTimer.current = null;
      }
    };
  }, [backgroundTimeoutMs, isAvailable, stop]);
}
