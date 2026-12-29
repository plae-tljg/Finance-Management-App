import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useDatabaseSetup } from './useDatabaseSetup';
import { useTransactionService } from '@/services/business/TransactionService';
import { useBudgetService } from '@/services/business/BudgetService';
import { useAccountService } from '@/services/business/AccountService';
import { useCategoryService } from '@/services/business/CategoryService';
import { extractTransactionsFromImages } from '@/services/business/AIService';
import { getPreferences } from '@/services/business/preferences';
import { importSelected, restoreDrafts, saveDrafts } from '@/services/business/importDrafts';
import {
  DraftEdit, editDraft, ImportContext, ImportDraft, indexLedger, makeDrafts, reviewDrafts,
} from '@/services/business/importReview';
import { generateId, getImageProvider, AIProvider } from '@/utils/aiStorage';

export type ImportStep = 'loading' | 'select' | 'analyzing' | 'review' | 'confirm' | 'discard' | 'importing' | 'done';
const empty: ImportContext = { categories: [], accounts: [], budgets: [], ledger: [] };

export function useImageImport() {
  const { isReady, databaseService, error: databaseError, retry } = useDatabaseSetup();
  const transactions = useTransactionService(databaseService);
  const budgets = useBudgetService(databaseService);
  const accounts = useAccountService(databaseService);
  const categories = useCategoryService(databaseService);
  const [context, setContext] = useState<ImportContext>(empty);
  const [step, setStep] = useState<ImportStep>('loading');
  const [images, setImages] = useState<string[]>([]);
  const [provider, setProvider] = useState<AIProvider | null>(null);
  const [rows, setRows] = useState<ImportDraft[]>([]);
  const current = useRef<ImportDraft[]>([]);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saveError, setSaveError] = useState(false);
  const loadVersion = useRef(0);
  const running = useRef(false);
  const request = useRef<AbortController | null>(null);
  const ledgerIndex = useMemo(() => indexLedger(context.ledger), [context.ledger]);
  const reviews = useMemo(() => reviewDrafts(rows, context, ledgerIndex), [rows, context, ledgerIndex]);
  const selected = reviews.filter(r => r.row.included);

  const loadContext = useCallback(async (): Promise<ImportContext> => {
    const [active, available, all, ledger] = await Promise.all([
      categories.getActiveCategories(), accounts.getActiveAccounts(), budgets.getBudgets(), transactions.getTransactions(),
    ]);
    return { categories: active, accounts: available, budgets: all, ledger };
  }, [categories, accounts, budgets, transactions]);

  const showRows = useCallback((next: ImportDraft[]) => {
    current.current = next;
    setRows(next);
  }, []);

  const reload = useCallback(() => {
    if (!isReady) return;
    const version = ++loadVersion.current;
    setStep('loading');
    setError('');
    setMessage('');
    setProvider(null);
    // A missing key or unavailable secure store must not block local review.
    getImageProvider().then(p => {
      if (loadVersion.current === version) setProvider(p);
    }).catch(() => {
      if (loadVersion.current === version) setError('读取视觉模型失败，请检查 AI 配置和设备安全存储。');
    });
    restoreDrafts(loadContext).then(({ rows: saved, context: loaded }) => {
      if (loadVersion.current !== version) return;
      setContext(loaded);
      showRows(saved);
      setSaveError(false);
      setStep(saved.length ? 'review' : 'select');
    }).catch(() => {
      if (loadVersion.current === version) setError('无法读取草稿或账本，请重试。');
    });
  }, [isReady, loadContext, showRows]);

  useFocusEffect(useCallback(() => {
    reload();
    return () => {
      loadVersion.current++;
      request.current?.abort();
    };
  }, [reload]));

  const persist = (next: ImportDraft[]) => {
    showRows(next);
    saveDrafts(next).then(() => setSaveError(false), () => setSaveError(true));
  };

  const pickImages = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.85, selectionLimit: 6,
      });
      if (result.canceled) return;
      setImages([]);
      if (result.assets.length > 6 || result.assets.reduce((sum, a) => sum + (a.fileSize || 0), 0) > 15 * 1024 * 1024) {
        setError('请分批选择，每次最多 6 张、共 15 MB。');
        return;
      }
      setImages(result.assets.map(a => a.uri));
      setError('');
    } catch {
      setError('无法打开图片，请检查相册权限。');
    }
  };

  const sendImages = async () => {
    if (step !== 'select' || running.current || !provider || !images.length) return;
    running.current = true;
    const version = loadVersion.current;
    const controller = new AbortController();
    request.current = controller;
    setStep('analyzing');
    setError('');
    setMessage('');
    setStatus('准备识别…');
    setPreview('');
    try {
      const prefs = await getPreferences().catch(() => { throw new Error('无法读取记账偏好，请检查设置。'); });
      // Use the exact endpoint and model displayed at consent time.
      const extracted = await extractTransactionsFromImages(provider, images, context.categories,
        (status, preview) => { setStatus(status); setPreview(preview ?? ''); }, controller);
      if (controller.signal.aborted) throw new Error('识别已取消。');
      if (!extracted.length) throw new Error('没有识别到交易，请核对图片。');
      const drafts = makeDrafts(extracted, context, prefs, generateId());
      persist([...current.current, ...drafts]);
      setImages([]);
      setStep('review');
      setMessage(`新增 ${drafts.length} 笔草稿，请核对。`);
    } catch (err) {
      if (loadVersion.current !== version) return;
      setError(err instanceof Error ? err.message : '识别失败，请重试。');
      setStep('select');
    } finally {
      running.current = false;
      request.current = null;
    }
  };

  const update = (id: string, change: DraftEdit) => {
    if (step !== 'review' || running.current) return;
    setMessage('');
    persist(current.current.map(row => row.externalId === id ? editDraft(row, change, context) : row));
  };

  const selectSafe = (select: boolean) => {
    persist(reviews.map(({ row, duplicate, transfer, error }) =>
      ({ ...row, included: select && !duplicate && !transfer && !error })));
  };

  const discard = async () => {
    if (step !== 'discard' || running.current) return;
    running.current = true;
    try {
      const next = rows.filter(row => !row.included);
      await saveDrafts(next);
      showRows(next);
      setMessage('');
      setError('');
      setStep(next.length ? 'review' : 'select');
    } catch {
      setError('草稿删除失败，请重试。');
    } finally {
      running.current = false;
    }
  };

  const confirm = async () => {
    if (step !== 'confirm' || running.current || !selected.length || saveError || selected.some(r => r.error)) return;
    running.current = true;
    setStep('importing');
    setProgress(0);
    setError('');
    try {
      const result = await importSelected(rows, context, loadContext, transactions.createTransaction, setProgress);
      showRows(result.rows);
      setContext(result.context);
      setMessage(result.message);
      setStep(result.rows.length ? 'review' : 'done');
    } catch {
      setError('无法确认入账结果，请重新读取账本和草稿后再试。');
      setStep('loading');
    } finally {
      running.current = false;
    }
  };

  return {
    step, setStep, images, provider, reviews, selected, context, status, preview, progress, message,
    error: databaseError ? '数据库初始化失败，请重试。' : error,
    saveError, retrySave: () => persist(current.current),
    reload: databaseError ? retry : reload,
    pickImages, sendImages, cancelRequest: () => request.current?.abort(),
    clearImages: () => { setImages([]); setError(''); },
    update, selectSafe, confirm, discard,
  };
}
