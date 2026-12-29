import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';
import { NativeModules, Platform } from 'react-native';
import { databaseService } from './DatabaseService';
import { initializeDatabase } from './initialize';
import { prepareCandidate, replaceLedger, verifyDatabase } from './backupSqlite';

const settingsKey = 'finance.automaticBackups.v1';
export const retentionOptions = [3, 7, 14] as const;
export type BackupSettings = { enabled: boolean; keep: typeof retentionOptions[number] };
export type LocalBackup = { name: string; date: Date; automatic: boolean; upgrade: boolean };
export type RestorePreview = { version: number; count: number };
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const localName = /^FinanceManager_(auto|backup|upgrade)_(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3})Z\.db$/;
let busy = false;
let restoring = false;

export function isRestoreInProgress() {
  return restoring;
}

async function exclusive<T>(action: () => Promise<T>) {
  if (Platform.OS === 'web') throw new Error('请在手机上管理备份');
  if (busy) throw new Error('备份或恢复正在进行，请稍后重试');
  busy = true;
  try {
    return await action();
  } finally {
    busy = false;
  }
}

async function assertOffline() {
  const server = NativeModules.FinanceWebServer;
  if (Platform.OS !== 'android' || !server) return;
  const status = await server.getStatus();
  if (status?.running !== false || status.activeConnections > 0) {
    throw new Error('请先关闭「设置 → Web 模式」，再恢复数据');
  }
}

function folder() {
  if (!FileSystem.documentDirectory) throw new Error('无法访问本机备份目录');
  return `${FileSystem.documentDirectory}backups/`;
}

export function localBackupUri(name: string) {
  if (!localName.test(name)) throw new Error('备份文件名无效');
  return folder() + name;
}

export async function listLocalBackups(): Promise<LocalBackup[]> {
  const path = folder();
  if (!(await FileSystem.getInfoAsync(path)).exists) return [];
  const backups: LocalBackup[] = [];
  for (const name of await FileSystem.readDirectoryAsync(path)) {
    const match = name.match(localName);
    if (!match) continue;
    const date = new Date(`${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`);
    if (Number.isFinite(date.getTime())) backups.push({ name, date, automatic: match[1] === 'auto', upgrade: match[1] === 'upgrade' });
  }
  return backups.sort((a, b) => b.date.getTime() - a.date.getTime());
}

export function deleteLocalBackup(name: string) {
  return exclusive(() => FileSystem.deleteAsync(localBackupUri(name)));
}

// Expo SQLite expects a native path. Expo FileSystem expects a file:// URI.
function nativePath(uri: string) {
  if (!uri.startsWith('file:///')) throw new Error('无法访问临时数据库');
  return decodeURIComponent(uri.slice('file://'.length));
}

async function open(path: string) {
  const { openDatabaseAsync } = require('expo-sqlite') as typeof import('expo-sqlite');
  const slash = path.lastIndexOf('/');
  return openDatabaseAsync(path.slice(slash + 1), { useNewConnection: true }, path.slice(0, slash));
}

async function temporary<T>(directory: string | null, fn: (uri: string) => Promise<T>) {
  if (!directory) throw new Error('无法访问临时目录');
  const uri = `${directory}FinanceManager_${stamp()}_${Math.random().toString(36).slice(2)}.db`;
  try {
    return await fn(uri);
  } finally {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      await FileSystem.deleteAsync(uri + suffix, { idempotent: true }).catch(() => undefined);
    }
  }
}

async function snapshot(live: SQLiteDatabase, uri: string, requireCurrent = true) {
  const path = nativePath(uri);
  await live.runAsync('VACUUM main INTO ?', path);
  const copy = await open(path);
  try {
    await verifyDatabase(copy, requireCurrent);
  } finally {
    await copy.closeAsync();
  }
}

async function saveLocal(live: SQLiteDatabase, kind: 'auto' | 'backup' | 'upgrade') {
  const dir = folder();
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const name = `FinanceManager_${kind}_${stamp()}.db`;
  const to = localBackupUri(name);
  if ((await FileSystem.getInfoAsync(to)).exists) throw new Error('备份已存在，请稍后重试');
  return temporary(dir, async from => {
    await snapshot(live, from, kind !== 'upgrade');
    await FileSystem.moveAsync({ from, to });
    return name;
  });
}

export async function getBackupSettings(): Promise<BackupSettings> {
  const raw = await AsyncStorage.getItem(settingsKey);
  const config = raw && JSON.parse(raw);
  return {
    enabled: config?.enabled === true,
    keep: retentionOptions.includes(config?.keep) ? config.keep : 7,
  };
}

async function backupIfDue(settings: BackupSettings) {
  if (!settings.enabled) return;
  const automatic = (await listLocalBackups()).filter(b => b.automatic);
  if (automatic[0]?.date.toDateString() === new Date().toDateString()) return;
  const name = await saveLocal(databaseService.getConnection(), 'auto');
  // Only prune after a new snapshot passes validation. Recovery copies,
  // including ones from earlier app releases, require manual deletion.
  for (const old of automatic.slice(settings.keep - 1)) {
    await FileSystem.deleteAsync(localBackupUri(old.name));
  }
  return name;
}

export function saveBackupSettings(settings: BackupSettings) {
  return exclusive(async () => {
    if (!retentionOptions.includes(settings.keep)) throw new Error('备份保留数量无效');
    await AsyncStorage.setItem(settingsKey, JSON.stringify(settings));
    return backupIfDue(settings);
  });
}

/** An upgrade snapshot is independent of optional daily backups. */
export async function startLocalLedger(db: SQLiteDatabase) {
  await initializeDatabase(db, async () => {
    try {
      await exclusive(() => saveLocal(db, 'upgrade'));
    } catch {
      throw new Error('升级前无法保存并验证账本副本。请检查可用空间后重试。');
    }
  });
  await runAutomaticBackup();
}

/** Daily backup errors must not block startup. */
export async function runAutomaticBackup() {
  if (Platform.OS === 'web') return;
  try {
    await exclusive(async () => backupIfDue(await getBackupSettings()));
  } catch {
    console.warn('自动备份未完成，请检查本机存储空间和备份设置');
  }
}

export function exportDatabase() {
  return exclusive(() => temporary(FileSystem.cacheDirectory, async uri => {
    await snapshot(databaseService.getConnection(), uri);
    const info = await FileSystem.getInfoAsync(uri, { md5: true });
    if (!info.exists || !info.size) throw new Error('无法读取导出文件');
    // SDK 52 only writes SAF destinations via a full Base64 string. Avoid
    // holding several copies of a large ledger on the native and JS heaps.
    if (Platform.OS !== 'android' || info.size > 12 * 1024 * 1024) {
      if (!(await Sharing.isAvailableAsync())) throw new Error('设备不支持分享文件');
      await Sharing.shareAsync(uri, { mimeType: 'application/x-sqlite3', dialogTitle: '保存数据库备份' });
      return;
    }
    const saf = FileSystem.StorageAccessFramework;
    const permission = await saf.requestDirectoryPermissionsAsync();
    if (!permission.granted) return;
    const name = `FinanceManager_${stamp()}.db`;
    const content = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const destination = await saf.createFileAsync(permission.directoryUri, name, 'application/x-sqlite3');
    await saf.writeAsStringAsync(destination, content, { encoding: FileSystem.EncodingType.Base64 });
    const saved = await FileSystem.getInfoAsync(destination, { md5: true });
    if (!saved.exists || !info.md5 || info.md5 !== saved.md5) {
      throw new Error('无法验证导出文件，请保留原始数据并重新导出');
    }
    return name;
  }));
}

async function dataVersion(writer: SQLiteDatabase) {
  const row = await writer.getFirstAsync<{ data_version: number }>('PRAGMA main.data_version');
  if (!row || !Number.isInteger(row.data_version)) throw new Error('无法确认数据库写入状态');
  return row.data_version;
}

async function install(live: SQLiteDatabase, path: string) {
  const writer = await open(live.databasePath);
  try {
    // data_version only advances for commits from *other* connections.
    // Sample it while locked and check it under the same lock on rollback.
    let originalVersion: number;
    const recovery = await replaceLedger(writer, path, async () => {
      originalVersion = await dataVersion(writer);
      return saveLocal(live, 'backup');
    }, assertOffline);
    try {
      await initializeDatabase(live);
      await verifyDatabase(live, true);
    } catch {
      try {
        await writer.execAsync('DETACH DATABASE incoming');
        await replaceLedger(writer, nativePath(localBackupUri(recovery)), async () => {
          if (await dataVersion(writer) !== originalVersion) throw new Error('恢复后已有新的写入');
          return recovery;
        }, assertOffline);
      } catch {
        throw new Error(`恢复后检查失败，未能自动回退。请暂停记账，在「本机备份」中恢复原数据：${recovery}`);
      }
      throw new Error('恢复后检查失败，已自动还原原数据。');
    }
    return recovery;
  } finally {
    await writer.closeAsync();
  }
}

export function restoreDatabase(uri: string, confirm: (preview: RestorePreview) => Promise<boolean>) {
  return exclusive(() => temporary(FileSystem.cacheDirectory, async staged => {
    const live = databaseService.getConnection();
    await assertOffline();
    await FileSystem.copyAsync({ from: uri, to: staged });
    const path = nativePath(staged);
    const candidate = await open(path);
    let preview: RestorePreview;
    try {
      preview = await prepareCandidate(candidate);
    } finally {
      await candidate.closeAsync();
    }
    if (!await confirm(preview)) return;
    restoring = true;
    try {
      await assertOffline();
      if (live !== databaseService.getConnection() || await live.isInTransactionAsync()) {
        throw new Error('数据库正在使用中，请稍后重试');
      }
      return await install(live, path);
    } finally {
      restoring = false;
    }
  }));
}
