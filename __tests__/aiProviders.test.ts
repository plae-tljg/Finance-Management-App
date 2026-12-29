import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { fetch } from 'expo/fetch';
import { TextDecoder as NodeDecoder, TextEncoder as NodeEncoder } from 'util';
import {
  addProvider, deleteProvider, getDefaultProvider, getImageProvider, getProviders, normalizeBaseUrl,
  setImageProvider,
} from '@/utils/aiStorage';
import { extractTransactionsFromImages, parseAIResponse, testConnection } from '@/services/business/AIService';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn(),
}));

const storageKey = '@ai_providers';
const chat = {
  id: 'seed_mimo', name: '聊天', apiKey: 'mock-chat-credential', modelName: 'chat',
  isDefault: true, baseUrl: 'https://example.com/v1',
};
const vision = {
  ...chat, id: 'custom', name: '视觉', isDefault: false, imageModelName: 'vision',
  apiKey: 'mock-image-credential', isImageDefault: true,
};
const image = 'data:image/png;base64,example';
const secrets = new Map<string, string>();
const mockFetch = fetch as jest.Mock;
const platform = Platform.OS;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  secrets.clear();
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (id, value) => { secrets.set(id, value); });
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async id => secrets.get(id) ?? null);
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async id => { secrets.delete(id); });
});
afterEach(() => { Object.assign(Platform, { OS: platform }); });

it('migrates legacy keys once, separates chat from vision, and removes deleted secure credentials', async () => {
  await AsyncStorage.setItem(storageKey, JSON.stringify([chat]));
  await Promise.all([getProviders(), getDefaultProvider()]);
  expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
  expect(await AsyncStorage.getItem(storageKey)).not.toMatch(/apiKey|credential/);
  expect(await getImageProvider()).toBeNull();
  await addProvider({ ...vision, isImageDefault: false });
  expect(await getImageProvider()).toBeNull();
  await setImageProvider(vision.id);
  expect(await getDefaultProvider()).toMatchObject(chat);
  expect(await getImageProvider()).toMatchObject({ modelName: 'vision', apiKey: vision.apiKey });
  await deleteProvider(vision.id);
  expect(await getImageProvider()).toBeNull();
  expect(secrets.size).toBe(1);
});

it('preserves original storage on migration failure, then retries safely', async () => {
  const raw = JSON.stringify([chat, vision]);
  await AsyncStorage.setItem(storageKey, raw);
  jest.mocked(SecureStore.getItemAsync).mockResolvedValueOnce(null);
  await expect(getProviders()).rejects.toThrow();
  expect(await AsyncStorage.getItem(storageKey)).toBe(raw);
  expect(secrets.size).toBe(0);
  expect((await getProviders()).length).toBe(2);
  expect(await AsyncStorage.getItem(storageKey)).not.toContain('credential');
});

it('keeps web secrets in memory only, including migrated ones', async () => {
  Object.assign(Platform, { OS: 'web' });
  await AsyncStorage.setItem(storageKey, JSON.stringify([chat]));
  await addProvider(vision);
  expect(await getDefaultProvider()).toMatchObject(chat);
  expect(await AsyncStorage.getItem(storageKey)).not.toMatch(/apiKey|credential/);
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
});

it('accepts HTTPS custom paths and rejects URL credentials or query strings', () => {
  expect(normalizeBaseUrl('https://example.com/proxy/v1/chat/completions/')).toBe('https://example.com/proxy/v1');
  expect(normalizeBaseUrl('https://user:pass@example.com/v1')).toBe('');
  expect(normalizeBaseUrl('https://example.com/v1?token=abc')).toBe('');
  expect(normalizeBaseUrl('http://example.com')).toBe('');
});

it('preserves unknown fields for review without guessing and rejects incomplete responses', () => {
  expect(parseAIResponse('```json\n[{"paymentMethod":"未注明","amount":null}]\n```')[0]).toMatchObject({
    amount: '', categoryName: '', type: null, date: '', paymentMethod: null,
  });
  expect(() => parseAIResponse('[{"amount": 2},')).toThrow();
});

it('streams only completed transaction previews, sends user categories and the selected visual model once', async () => {
  const notify = jest.fn();
  const chunks = [
    { reasoning_content: 'private' }, { content: '<think>private</think>[' },
    { content: '{"name":"咖啡","amount":12}' }, { content: ']' },
  ];
  const body = chunks.map(delta => `data: ${JSON.stringify({ choices: [{ delta }] })}\r\n`).join('').trim();
  const encoder = new NodeEncoder();
  const bytes = encoder.encode(body);
  const offset = encoder.encode(body.slice(0, body.indexOf('咖啡'))).length + 1;
  const read = jest.fn().mockResolvedValueOnce({ done: false, value: bytes.slice(0, offset) })
    .mockResolvedValueOnce({ done: false, value: bytes.slice(offset) }).mockResolvedValueOnce({ done: true });
  mockFetch.mockResolvedValueOnce({
    ok: true, headers: { get: () => 'text/event-stream' }, body: { getReader: () => ({ read }) },
  });
  const decoder = global.TextDecoder;
  try {
    Object.assign(global, { TextDecoder: NodeDecoder });
    const result = await extractTransactionsFromImages(vision, [image], [{ name: '自建分类', type: 'expense' }], notify);
    expect(result[0].name).toBe('咖啡');
  } finally {
    global.TextDecoder = decoder;
  }
  expect(JSON.stringify(notify.mock.calls)).not.toContain('private');
  expect(JSON.stringify(notify.mock.calls)).toContain('咖啡');
  const request = mockFetch.mock.calls[0][1];
  expect(request.body).toContain('自建分类');
  expect(JSON.parse(request.body).model).toBe('vision');
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('never resends media on failure or exposes error bodies or reasoning-only messages', async () => {
  const notify = jest.fn();
  await expect(extractTransactionsFromImages(chat, [image], [], notify)).rejects.toThrow('视觉模型');
  expect(mockFetch).not.toHaveBeenCalled();
  mockFetch.mockResolvedValueOnce({
    ok: true, headers: { get: () => 'application/json' },
    json: async () => ({ choices: [{ message: { reasoning_content: '[{"name":"private"}]' } }] }),
  });
  await expect(extractTransactionsFromImages(vision, [image], [], notify)).rejects.toThrow('未返回');
  expect(mockFetch).toHaveBeenCalledTimes(1);
  mockFetch.mockResolvedValueOnce({ ok: false, status: 401, text: async () => chat.apiKey });
  const test = await testConnection(chat);
  expect(test.message).not.toContain(chat.apiKey);
  expect(test.ok).toBe(false);
});
