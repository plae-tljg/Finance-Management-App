import React from 'react';
import { act, create } from 'react-test-renderer';
import { useImageImport } from '@/hooks/useImageImport';
import { getPendingImportCount } from '@/services/business/importDrafts';

const mockCreate = jest.fn(async entry => ({ ...entry, id: 20 }));
const mockTransactions = { createTransaction: mockCreate, getTransactions: async () => [] };
const mockBudgets = { getBudgets: async () => [] };
const mockAccounts = { getActiveAccounts: async () => [] };
const mockCategories = { getActiveCategories: async () => [{ name: '通勤', type: 'expense', id: 6 }] };
const mockExtract = jest.fn(async () => [{
  name: '地铁', amount: '2.30', date: '2026-05-08', time: '', type: 'expense',
  categoryName: '通勤', fee: '', paymentMethod: null, description: '',
}]);

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file://test.jpg' }] }),
}));
jest.mock('@/utils/aiStorage', () => ({
  generateId: () => 'id',
  getImageProvider: async () => ({ name: '测试', imageModelName: 'visual', isImageDefault: true }),
}));
jest.mock('@/hooks/useDatabaseSetup', () => ({ useDatabaseSetup: () => ({ isReady: true }) }));
jest.mock('@/services/business/TransactionService', () => ({ useTransactionService: () => mockTransactions }));
jest.mock('@/services/business/BudgetService', () => ({ useBudgetService: () => mockBudgets }));
jest.mock('@/services/business/AccountService', () => ({ useAccountService: () => mockAccounts }));
jest.mock('@/services/business/CategoryService', () => ({ useCategoryService: () => mockCategories }));
jest.mock('@/services/business/AIService', () => ({
  extractTransactionsFromImages: () => mockExtract(),
}));

it('requires a send action and separate posting confirmation, recovers edits without images and guards both double taps', async () => {
  let state!: ReturnType<typeof useImageImport>;
  function Form() {
    state = useImageImport();
    return null;
  }
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<Form />); });
  expect(state.step).toBe('select');
  await act(async () => { await state.pickImages(); });
  expect(mockExtract).not.toHaveBeenCalled();
  await act(async () => { await Promise.all([state.sendImages(), state.sendImages()]); });
  expect(mockExtract).toHaveBeenCalledTimes(1);
  expect(state.step).toBe('review');
  expect(state.images).toEqual([]);
  expect(state.selected).toHaveLength(0);
  await act(async () => {
    state.update(state.reviews[0].row.externalId, { amount: '3.20', included: true });
    await state.confirm();
  });
  expect(mockCreate).not.toHaveBeenCalled();
  expect(await getPendingImportCount()).toBe(1);
  await act(async () => { tree.unmount(); });
  await act(async () => { tree = create(<Form />); });
  expect(state.selected[0].row.amount).toBe('3.20');
  expect(state.images).toEqual([]);
  expect(mockExtract).toHaveBeenCalledTimes(1);
  act(() => state.setStep('confirm'));
  await act(async () => { await Promise.all([state.confirm(), state.confirm()]); });
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
    categoryId: 6, budgetId: null, accountId: null, amount: 3.2, source: 'image',
  }));
  expect(await getPendingImportCount()).toBe(0);
  expect(state.step).toBe('done');
  tree.unmount();
});
