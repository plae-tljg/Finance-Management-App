import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export interface AIProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  modelName: string;
  isDefault: boolean;
  imageModelName?: string;
  isImageDefault?: boolean;
}

type Metadata = Omit<AIProvider, 'apiKey'> & { secretId?: string };
const STORAGE_KEY = '@ai_providers';
const sessionKeys = new Map<string, string>();

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

// Do not accept credentials, query parameters or fragments in public metadata.
export function normalizeBaseUrl(value: string): string {
  const url = value.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
  return /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/[a-z0-9._~/-]*)?$/i.test(url) ? url : '';
}

async function readSecret(id: string, baseUrl: string): Promise<string> {
  const raw = Platform.OS === 'web' ? sessionKeys.get(id) : await SecureStore.getItemAsync(id);
  if (!raw) return '';
  const saved = JSON.parse(raw);
  return saved.baseUrl === baseUrl ? saved.apiKey : '';
}

async function removeSecret(id: string) {
  if (Platform.OS === 'web') sessionKeys.delete(id);
  else await SecureStore.deleteItemAsync(id);
}

async function writeSecret(id: string, { baseUrl, apiKey }: AIProvider) {
  const value = JSON.stringify({ baseUrl, apiKey });
  if (Platform.OS === 'web') sessionKeys.set(id, value);
  else await SecureStore.setItemAsync(id, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  if (await readSecret(id, baseUrl) !== apiKey) throw new Error('无法验证密钥');
}

// Serialize read-modify-write operations, including first-use migration.
let pending = Promise.resolve();
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const result = pending.then(job);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

async function persist(providers: AIProvider[], previous: Metadata[], old: AIProvider[]) {
  const staged: string[] = [];
  const metadata: Metadata[] = [];
  const chat = providers.find(p => p.isDefault) ?? providers[0];
  const image = providers.find(p => p.isImageDefault && p.imageModelName);
  try {
    for (const provider of providers) {
      const { id, name, baseUrl, modelName, imageModelName, apiKey } = provider;
      const index = previous.findIndex(p => p.id === id);
      let secretId = previous[index]?.secretId;
      if (apiKey && (!secretId || old[index]?.apiKey !== apiKey || old[index]?.baseUrl !== baseUrl)) {
        secretId = `finance.ai.${generateId()}`;
        staged.push(secretId);
        await writeSecret(secretId, provider);
      }
      metadata.push({
        id, name, baseUrl, modelName, imageModelName,
        isDefault: provider === chat, isImageDefault: provider === image,
        secretId: apiKey ? secretId : undefined,
      });
    }
    // Only remove legacy plaintext after every key has been verified.
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(metadata));
  } catch (error) {
    await Promise.all(staged.map(id => removeSecret(id).catch(() => undefined)));
    throw error;
  }
  for (const { secretId } of previous) {
    if (secretId && !metadata.some(p => p.secretId === secretId)) await removeSecret(secretId);
  }
  return metadata;
}

async function load() {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  const records: (Metadata & { apiKey?: string })[] = raw ? JSON.parse(raw) : [];
  const providers = await Promise.all(records.map(async ({ secretId, apiKey, ...record }) => {
    const baseUrl = normalizeBaseUrl(record.baseUrl);
    return {
      ...record, baseUrl,
      apiKey: apiKey || (secretId ? await readSecret(secretId, baseUrl) : ''),
    };
  }));
  const metadata = records.some(p => 'apiKey' in p)
    ? await persist(providers, records, [])
    : records;
  return { metadata, providers };
}

function changeProviders(change: (providers: AIProvider[]) => AIProvider[]): Promise<void> {
  return exclusive(async () => {
    const { providers, metadata } = await load();
    const next = change(providers).map(p => ({ ...p, baseUrl: normalizeBaseUrl(p.baseUrl) }));
    await persist(next, metadata, providers);
  });
}

export function getProviders(): Promise<AIProvider[]> {
  return exclusive(async () => (await load()).providers);
}

export function saveProviders(providers: AIProvider[]) {
  return changeProviders(() => providers);
}

export function addProvider(provider: AIProvider) {
  return changeProviders(list => [...list, provider]);
}

export function updateProvider(id: string, updates: Partial<AIProvider>) {
  return changeProviders(list => list.map(p => p.id === id ? { ...p, ...updates, id } : p));
}

export function deleteProvider(id: string) {
  return changeProviders(list => list.filter(p => p.id !== id));
}

export async function getDefaultProvider(): Promise<AIProvider | null> {
  const providers = await getProviders();
  const provider = providers.find(p => p.isDefault) ?? providers[0];
  return provider?.apiKey && provider.baseUrl ? provider : null;
}

export async function getImageProvider(): Promise<AIProvider | null> {
  const provider = (await getProviders()).find(p => p.isImageDefault);
  return provider?.apiKey && provider.baseUrl && provider.imageModelName
    ? { ...provider, modelName: provider.imageModelName }
    : null;
}

export function setDefaultProvider(id: string) {
  return changeProviders(list => list.map(p => ({ ...p, isDefault: p.id === id })));
}

export function setImageProvider(id: string | null) {
  return changeProviders(list => list.map(p => ({ ...p, isImageDefault: p.id === id })));
}
