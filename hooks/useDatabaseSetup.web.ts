import { useState, useCallback, useEffect } from 'react';
import { databaseService, getDatabaseService } from '@/services/database';

// 全局初始化状态
let isDatabaseInitialized = false;
let connecting: Promise<void> | undefined;

async function connect() {
  const db = getDatabaseService();
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (token) {
    window.sessionStorage.setItem('finance.lan', token);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  await db.connect?.(window.location.origin, token ?? window.sessionStorage.getItem('finance.lan') ?? undefined);
  isDatabaseInitialized = true;
}

export function useDatabaseSetup() {
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const setupDatabase = useCallback(async () => {
    if (isDatabaseInitialized) {
      setIsReady(true);
      return;
    }

    try {
      connecting ??= connect().finally(() => { connecting = undefined; });
      await connecting;
      setIsReady(true);
      setError(null);
    } catch (err) {
      console.error('数据库初始化失败:', err);
      setError(err instanceof Error ? err : new Error('数据库初始化失败'));
      setIsReady(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const initialize = async () => {
      await setupDatabase();
      if (!isMounted) return;
    };

    initialize();

    return () => {
      isMounted = false;
    };
  }, [setupDatabase]);

  const retry = useCallback(async () => {
    setError(null);
    await setupDatabase();
  }, [setupDatabase]);

  return { isReady, error, databaseService, retry };
}
