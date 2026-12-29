import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useFinance } from '@/contexts/FinanceContext';
import { useAccountMonthlyBalanceService } from '@/services/business/AccountMonthlyBalanceService';
import { useAccountService } from '@/services/business/AccountService';
import { useBudgetService } from '@/services/business/BudgetService';
import { useCategoryService } from '@/services/business/CategoryService';
import { useTransactionService } from '@/services/business/TransactionService';
import { getPreferences } from '@/services/business/preferences';
import { respond, type Turn } from '@/services/assistant/assistant';
import { confirmDraft } from '@/services/assistant/drafts';
import { putConversation, readHistory, saveHistory } from '@/services/assistant/history';
import { InputError, newId, type Conversation, type Draft, type Ledger, type Message } from '@/services/assistant/types';

export function useSecretary() {
  const { databaseService, isReady } = useDatabaseSetup();
  const { categories, refreshTransactions } = useFinance();
  const transactionService = useTransactionService(databaseService);
  const ledger: Ledger = {
    transactions: transactionService.getTransactionsByMonth,
    accounts: useAccountService(databaseService).getAccounts,
    categories: useCategoryService(databaseService).getCategories,
    budgets: useBudgetService(databaseService).getBudgetsByMonth,
    balances: useAccountMonthlyBalanceService(databaseService).getAccountBalancesByMonth,
    preferences: getPreferences,
  };
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [id, select] = useState('');
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [activity, setActivity] = useState<string[]>([]);
  const [thinking, setThinking] = useState(false);
  const [saving, setSaving] = useState(false);
  const active = useRef<AbortController>();
  const savingRef = useRef(false);
  const current = conversations.find(c => c.id === id);
  const busy = thinking || saving || !ready || !isReady;

  useEffect(() => {
    let mounted = true;
    readHistory().then(list => {
      if (mounted) {
        setConversations(list);
        select(list[0]?.id ?? '');
      }
    }).catch(() => {
      if (mounted) setNotice('未能读取历史，本次对话可能无法保存。');
    }).finally(() => {
      if (mounted) setReady(true);
    });
    return () => { mounted = false; };
  }, []);

  const persist = (list: Conversation[]) => {
    setConversations(list);
    saveHistory(list).catch(() => setNotice('未能保存对话更改，请检查设备空间。'));
  };
  const stop = useCallback(() => active.current?.abort(), []);
  useFocusEffect(useCallback(() => stop, [stop]));

  async function send(prompt: string, consent?: Turn['consent']) {
    if (busy || active.current || savingRef.current || !prompt.trim()) return;
    const controller = new AbortController();
    active.current = controller;
    const history = current?.messages ?? [];
    const request: Message = { role: 'user', id: newId(), text: prompt.trim() };
    const conversation = { id: current?.id ?? newId(), messages: [...history, request] };
    select(conversation.id);
    persist(putConversation(conversations, conversation));
    setThinking(true);
    setNotice('');
    const steps: string[] = [];
    setActivity([]);
    try {
      const answer = await respond({
        prompt: request.text, ledger, history, consent, now: new Date(), signal: controller.signal,
        activity: status => {
          if (!controller.signal.aborted) {
            steps.push(status);
            setActivity([...steps]);
          }
        },
      });
      const reply: Message = {
        ...answer, id: newId(), role: 'assistant', activity: steps,
        provider: consent && answer.usage ? `${consent.name} · ${consent.modelName}` : undefined,
      };
      persist(putConversation(conversations, { ...conversation, messages: [...conversation.messages, reply] }));
    } finally {
      active.current = undefined;
      setThinking(false);
    }
  }

  async function review(draft: Draft, change: Draft) {
    if (busy || savingRef.current || active.current || !current || draft.state !== 'pending') return;
    setNotice('');
    if (change.state === 'saved') {
      savingRef.current = true;
      setSaving(true);
      try {
        await confirmDraft(draft, ledger, transactionService.createTransaction);
        void refreshTransactions();
      } catch (error) {
        setNotice(error instanceof InputError ? error.message : '未能确认保存结果，请核对流水。重复提交同一草稿不会重复记账。');
        return;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    }
    const messages = current.messages.map(m => m.drafts?.includes(draft)
      ? { ...m, drafts: m.drafts.map(d => d === draft ? change : d) } : m);
    persist(putConversation(conversations, { ...current, messages }));
  }

  function choose(next: string) {
    if (busy) return;
    setNotice('');
    select(next);
  }

  function clear() {
    if (busy) return;
    choose('');
    persist([]);
  }

  return {
    current, conversations, busy, thinking, saving, ready, notice, categories,
    choose, clear, send, review, stop, activity,
  };
}
