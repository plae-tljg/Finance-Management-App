import AsyncStorage from '@react-native-async-storage/async-storage';
import { ExtractedTransaction } from '@/services/business/AIService';
import {
  editDraft, ImportContext, makeDrafts, reviewDrafts, toTransaction, validateDraft,
} from '@/services/business/importReview';
import { getPendingImportCount, importSelected, restoreDrafts, saveDrafts } from '@/services/business/importDrafts';
import type { Entry } from '@/services/business/ledger';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-secure-store', () => ({}));

const context: ImportContext = {
  accounts: [{ id: 2, name: '存款' }, { id: 5, name: '零钱' }],
  categories: [
    { id: 3, name: '运动', type: 'expense' }, { id: 7, name: '奖励', type: 'income' },
    { id: 9, name: '兴趣', type: 'expense' },
  ],
  budgets: [
    { id: 10, name: '运动', categoryId: 3, accountId: null, month: '2026-03', period: 'monthly', startDate: '', endDate: '' },
    { id: 11, name: '每周', categoryId: 9, accountId: 5, month: '2026-02', period: 'weekly', startDate: '2026-02-27', endDate: '2026-03-05' },
  ],
  ledger: [],
};

const item: ExtractedTransaction = {
  name: '游泳馆', amount: '26.20', date: '2026-03-01', time: '00:12',
  type: 'expense', categoryName: '运动', description: '', fee: '', paymentMethod: '微信支付',
};
const [draft] = makeDrafts([item], context, { merchantRules: [] }, 'test');
const load = async () => ({ ...context, ledger: [...context.ledger] });
const insert = async (entry: Entry) => ({ ...entry, id: 1, createdAt: '', updatedAt: '' });

beforeEach(async () => { await AsyncStorage.clear(); });

it('uses only same-type categories and explicit preferences, keeping payment separate from accounts', () => {
  expect(draft).toMatchObject({ categoryId: 3, accountId: null, paymentMethod: '微信支付', included: false });
  const unknown = { ...item, categoryName: '奖励', paymentMethod: null };
  expect(makeDrafts([unknown], context, { merchantRules: [] }, 'u')[0]).toMatchObject({
    categoryId: null, paymentMethod: null, accountId: null,
  });
  expect(makeDrafts([unknown], context, {
    merchantRules: [{ keyword: '游泳', categoryId: 9 }], defaultPaymentMethod: '现金', defaultAccountId: 5,
  }, 'r')[0]).toMatchObject({ categoryId: 9, accountId: 5, paymentMethod: '现金' });
});

it('checks exact budget ranges and account after edits and permits no budget', () => {
  expect(draft.budgetId).toBe(10);
  const changed = editDraft(draft, { categoryId: 9 }, context);
  expect(changed.budgetId).toBeNull();
  const matched = editDraft(changed, { accountId: 5 }, context);
  expect(matched.budgetId).toBe(11);
  const later = editDraft(matched, { date: '2026-03-06' }, context);
  expect(toTransaction(later, context, 'group').budgetId).toBeNull();
  expect(validateDraft({ ...later, budgetId: 11 }, context)).toContain('预算');
  expect(validateDraft({ ...later, date: '2026-02-29' }, context)).toContain('日期');
  expect(validateDraft({ ...later, time: '24:00' }, context)).toContain('时间');
  expect(validateDraft({ ...later, amount: '0.001' }, context)).toContain('金额');
});

it('flags overlapping screenshots and ledger matches in local time', () => {
  const another = { ...draft, name: '游 泳馆', amount: '26.2', externalId: 'another' };
  const checks = reviewDrafts([draft, another], context);
  expect(checks[0].duplicate).toBeNull();
  expect(checks[1].duplicate).toContain('草稿');
  expect(reviewDrafts([another], { ...context, ledger: [toTransaction(draft, context, 'a')] })[0].duplicate).toContain('账本');
});

it('detects a potential transfer, requires distinct accounts and clears budget and category', () => {
  expect(reviewDrafts([{ ...draft, description: '提现' }], context)[0].transfer).toBe(true);
  expect(reviewDrafts([draft, { ...draft, type: 'income' }], context).every(r => r.transfer)).toBe(true);
  expect(reviewDrafts([draft], {
    ...context, ledger: [{ ...toTransaction(draft, context, 'prior'), type: 'income' }],
  })[0].transfer).toBe(true);
  const transfer = editDraft(draft, { type: 'transfer', accountId: 2 }, context);
  expect(validateDraft({ ...transfer, toAccountId: 2 }, context)).toContain('不同');
  expect(toTransaction({ ...transfer, toAccountId: 5, fee: '0.50' }, context, 'g')).toMatchObject({
    categoryId: null, budgetId: null, source: 'image', accountId: 2, toAccountId: 5, fee: 0.5,
  });
});

it('persists only editable metadata, counts unselected drafts and restores the latest change', async () => {
  const extra = { ...draft, uri: 'data:image/png;base64,sample', apiKey: 'private', name: '更正' };
  await Promise.all([saveDrafts([draft]), saveDrafts([extra])]);
  expect(await getPendingImportCount()).toBe(1);
  const saved = await AsyncStorage.getItem('finance.imageDrafts.v1');
  expect(saved).not.toMatch(/private|base64/);
  expect((await restoreDrafts(load)).rows).toEqual([{ ...draft, name: '更正' }]);
});

it('retains failed and unchecked rows, retries with stable external IDs and a fresh batch', async () => {
  const rows = [0, 1, 2, 3].map(i => ({ ...draft, name: `项目${i}`, externalId: `id:${i}`, included: i < 3 }));
  await saveDrafts(rows);
  const create = jest.fn(insert).mockRejectedValueOnce(new Error());
  const first = await importSelected(rows, context, load, create, jest.fn());
  expect(first.rows).toEqual([rows[0], rows[3]]);
  expect(create.mock.calls[1][0].batchId).toBe(create.mock.calls[2][0].batchId);
  const second = await importSelected(first.rows, first.context, async () => first.context, create, jest.fn());
  expect(create.mock.calls[3][0].batchId).not.toBe(create.mock.calls[1][0].batchId);
  expect(create.mock.calls[3][0].externalId).toBe(create.mock.calls[0][0].externalId);
  expect(second.rows).toEqual([rows[3]]);
  expect(await getPendingImportCount()).toBe(1);
});

it('blocks newly discovered duplicates and reconciles a crash after insertion without writing twice', async () => {
  const rows = [{ ...draft, included: true }];
  await saveDrafts(rows);
  const create = jest.fn(insert);
  const entry = toTransaction(draft, context, 'prior');
  const changed = async () => ({ ...context, ledger: [{ ...entry, externalId: 'other' }] });
  const result = await importSelected(rows, context, changed, create, jest.fn());
  expect(result.message).toContain('重新确认');
  expect(create).not.toHaveBeenCalled();
  const recovered = await restoreDrafts(async () => ({ ...context, ledger: [entry] }));
  expect(recovered.rows).toEqual([]);
  expect(await getPendingImportCount()).toBe(0);
});
