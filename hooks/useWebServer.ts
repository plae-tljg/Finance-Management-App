import { useCallback, useEffect, useState } from 'react';
import { NativeModules, Platform } from 'react-native';
import { isRestoreInProgress } from '@/services/database/backup';

const { FinanceWebServer } = NativeModules;

export interface WebServerStatus {
  token?: string;
  running: boolean;
  port: number;
  ipAddress: string | null;
  baseUrl: string | null;
  activeConnections: number;
}

export interface ConnectionLogEntry {
  timestamp: number;
  method: string;
  path: string;
  status: number;
  remoteAddress: string | null;
}

const NO_NATIVE_MODULE = !FinanceWebServer;

const initialStatus: WebServerStatus = {
  running: false,
  port: 8080,
  ipAddress: null,
  baseUrl: null,
  activeConnections: 0,
};

/**
 * Hook that wraps the native `FinanceWebServer` module on Android.
 *
 * On web this is a no-op: the running state is always `false` and
 * `start`/`stop` do nothing, because the web build itself IS the client
 * (it talks to the server at the current origin).
 */
export function useWebServer() {
  const [status, setStatus] = useState<WebServerStatus>(initialStatus);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    if (Platform.OS !== 'android' || NO_NATIVE_MODULE) return;
    try {
      const s: any = await FinanceWebServer.getStatus();
      setStatus({
        running: !!s?.running,
        token: s?.token,
        port: s?.port ?? 8080,
        ipAddress: s?.ipAddress ?? null,
        baseUrl: s?.ipAddress ? `http://${s.ipAddress}:${s.port ?? 8080}` : null,
        activeConnections: s?.activeConnections ?? 0,
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || NO_NATIVE_MODULE) return;
    refresh();
  }, [refresh]);

  const fetchConnectionLog = useCallback(async (): Promise<ConnectionLogEntry[]> => {
    if (Platform.OS !== 'android' || NO_NATIVE_MODULE) return [];
    try {
      const raw: any[] = await FinanceWebServer.getConnectionLog();
      return raw.map((r) => ({
        timestamp: Number(r.timestamp ?? 0),
        method: String(r.method ?? ''),
        path: String(r.path ?? ''),
        status: Number(r.status ?? 0),
        remoteAddress: r.remoteAddress ?? null,
      }));
    } catch {
      return [];
    }
  }, []);

  const start = useCallback(async (port = 8080): Promise<WebServerStatus> => {
    if (Platform.OS !== 'android' || NO_NATIVE_MODULE) {
      throw new Error('WebServer module is only available on Android in this build');
    }
    setError(null);
    try {
      if (isRestoreInProgress()) throw new Error('恢复账本期间请保持 Web 模式关闭');
      const res = await FinanceWebServer.start(port, null);
      const next: WebServerStatus = {
        running: !!res?.running,
        token: res?.token,
        port: res?.port ?? port,
        ipAddress: res?.ipAddress ?? null,
        baseUrl: res?.baseUrl ?? null,
        activeConnections: 0,
      };
      setStatus(next);
      return next;
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      setError(err);
      throw err;
    }
  }, []);

  const stop = useCallback(async () => {
    if (Platform.OS !== 'android' || NO_NATIVE_MODULE) return;
    try {
      await FinanceWebServer.stop();
      setStatus(initialStatus);
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      setError(err);
      throw err;
    }
  }, []);

  return {
    status,
    error,
    start,
    stop,
    refresh,
    fetchConnectionLog,
    isAvailable: !NO_NATIVE_MODULE,
  };
}
