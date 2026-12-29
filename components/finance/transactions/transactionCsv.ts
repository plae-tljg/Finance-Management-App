import { Platform } from 'react-native';
import type { TransactionRow } from './TransactionList';

function cell(value: string | number | null | undefined) {
  const text = String(value ?? '');
  // CSV quoting alone doesn't prevent a spreadsheet interpreting user text as a formula.
  const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const types = { income: '收入', expense: '支出', transfer: '转账' };

export function transactionCsv(rows: TransactionRow[]) {
  const lines = rows.map(t => [
    t.id, t.date, types[t.type], t.name, t.amount.toFixed(2), (t.fee ?? 0).toFixed(2),
    t.type === 'transfer' ? '' : t.categoryName, t.budgetId, t.accountName, t.toAccountName,
    t.paymentMethod, t.description,
  ].map(cell).join(','));
  return '\uFEFF编号,时间,类型,名称,金额,手续费,类别,预算编号,账户,转入账户,支付方式,备注\r\n' + lines.join('\r\n');
}

export async function exportTransactions(rows: TransactionRow[]) {
  const name = `transactions-${Date.now()}.csv`;
  const csv = transactionCsv(rows);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const [files, sharing] = await Promise.all([import('expo-file-system'), import('expo-sharing')]);
  if (!files.cacheDirectory || !await sharing.isAvailableAsync()) {
    throw new Error('本设备无法分享文件');
  }
  const path = files.cacheDirectory + name;
  try {
    await files.writeAsStringAsync(path, csv);
    await sharing.shareAsync(path, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: '导出交易记录' });
  } finally {
    await files.deleteAsync(path, { idempotent: true });
  }
}
