import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Conversation } from './types';

const key = 'finance.assistant.history.v1';
let writing = Promise.resolve();

export function putConversation(list: Conversation[], current: Conversation) {
  const next = [{ ...current, messages: current.messages.slice(-48) },
    ...list.filter(c => c.id !== current.id)].slice(0, 16);
  // Keep the single row below Android AsyncStorage's CursorWindow limit.
  while (JSON.stringify(next).length > 420000) {
    if (next.length > 1) next.pop();
    else next[0].messages = next[0].messages.slice(2);
  }
  return next;
}

export function saveHistory(conversations: Conversation[]) {
  const result = writing.then(() => conversations.length
    ? AsyncStorage.setItem(key, JSON.stringify(conversations))
    : AsyncStorage.removeItem(key));
  writing = result.catch(() => undefined);
  return result;
}

export async function readHistory(): Promise<Conversation[]> {
  await writing;
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  const list = JSON.parse(raw);
  if (!Array.isArray(list) || !list.every(c => typeof c?.id === 'string' && Array.isArray(c.messages)
    && c.messages.every((m: any) => typeof m?.text === 'string' && ['assistant', 'user'].includes(m.role)))) {
    throw new Error('对话记录格式错误');
  }
  return list;
}
