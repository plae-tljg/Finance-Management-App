import AsyncStorage from '@react-native-async-storage/async-storage';
import { PAYMENT_METHODS } from '../database/schemas/Transaction';

export interface Preferences {
  defaultAccountId?: number | null;
  defaultPaymentMethod?: string | null;
  merchantRules: { keyword: string; categoryId: number }[];
  reminders?: { name: string; day: number; type: 'expense' | 'income' }[];
}

const key = 'finance.preferences.v1';

export async function getPreferences(): Promise<Preferences> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return { merchantRules: [] };
  const p = JSON.parse(raw);
  return {
    defaultAccountId: p.defaultAccountId === undefined ? undefined
      : Number.isInteger(p.defaultAccountId) ? p.defaultAccountId : null,
    defaultPaymentMethod: PAYMENT_METHODS.includes(p.defaultPaymentMethod) ? p.defaultPaymentMethod : null,
    merchantRules: Array.isArray(p.merchantRules) ? p.merchantRules : [],
    reminders: Array.isArray(p.reminders) ? p.reminders : [],
  };
}

export function savePreferences(p: Preferences) {
  return AsyncStorage.setItem(key, JSON.stringify(p));
}
