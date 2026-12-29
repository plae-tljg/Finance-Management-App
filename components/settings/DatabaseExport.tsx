import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { useFinance } from '@/contexts/FinanceContext';
import {
  BackupSettings, deleteLocalBackup, exportDatabase, getBackupSettings,
  listLocalBackups, LocalBackup, localBackupUri, restoreDatabase, retentionOptions, saveBackupSettings,
} from '@/services/database/backup';
import theme from '@/theme';

function confirm(title: string, message: string, action: string) {
  return new Promise<boolean>(resolve => Alert.alert(title, message, [
    { text: '取消', style: 'cancel', onPress: () => resolve(false) },
    { text: action, style: 'destructive', onPress: () => resolve(true) },
  ], { cancelable: false }));
}

export function DatabaseExport() {
  return Platform.OS === 'web' ? null : <NativeBackups />;
}

function NativeBackups() {
  const { refreshAllData, isReady } = useFinance();
  const [settings, setSettings] = useState<BackupSettings>();
  const [backups, setBackups] = useState<LocalBackup[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [progress, setProgress] = useState('');
  const [warning, setWarning] = useState('');
  const busy = useRef(false);

  async function reload() {
    try {
      const [config, files] = await Promise.all([getBackupSettings(), listLocalBackups()]);
      setSettings(config);
      setBackups(files);
      setWarning('');
    } catch {
      setWarning('无法读取备份设置或本机备份，请检查存储空间。');
    }
  }

  useEffect(() => { void reload(); }, []);

  async function run(message: string, operation: () => Promise<unknown>) {
    if (busy.current) return;
    busy.current = true;
    setProgress(message);
    try {
      await operation();
    } catch (error) {
      Alert.alert('操作未完成', error instanceof Error ? error.message : '请检查文件、权限和可用存储空间');
    } finally {
      await reload();
      busy.current = false;
      setProgress('');
    }
  }

  async function restore(uri: string, name: string) {
    setProgress('正在检查备份…');
    const recovery = await restoreDatabase(uri, async ({ version, count }) => {
      const accepted = await confirm('确认恢复数据库', [
        `${name}（版本 ${version}，${count} 笔交易）`,
        '将替换当前所有账本数据，恢复前会保留一份本机备份。请只导入可信文件，恢复期间请勿关闭应用。',
      ].join('\n\n'), '替换并恢复');
      if (accepted) setProgress('正在备份原数据并恢复…');
      return accepted;
    });
    if (recovery) {
      setExpanded(true);
      await refreshAllData();
      Alert.alert('数据库已恢复', `如需撤销，请在「本机备份」中恢复原数据：\n${recovery}`);
    }
  }

  async function pickBackup() {
    // Android uses ACTION_OPEN_DOCUMENT (SAF), including providers that
    // return opaque content URIs or an unknown SQLite MIME type.
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (result.canceled) return;
    const { uri, name } = result.assets[0];
    try {
      await restore(uri, name);
    } finally {
      if (FileSystem.cacheDirectory && uri.startsWith(FileSystem.cacheDirectory)) {
        await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
      }
    }
  }

  const disabled = Boolean(progress) || !isReady;
  return (
    <Card style={styles.container}>
      <Text style={styles.title}>数据库备份与恢复</Text>
      <Text variant="caption">导出的数据库未加密，请妥善保管。恢复前请先关闭 Web 模式。</Text>
      <View style={styles.row}>
        <TouchableOpacity style={styles.button} disabled={disabled} onPress={() => run('正在导出…', async () => {
          const name = await exportDatabase();
          if (name) Alert.alert('导出完成', `已保存并校验：${name}`);
        })}>
          <Text style={styles.buttonText}>导出数据库</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} disabled={disabled} onPress={() => run('选择备份文件…', pickBackup)}>
          <Text style={styles.buttonText}>从文件恢复</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.row}>
        <Text style={styles.fill}>本机自动备份</Text>
        <Switch accessibilityLabel="本机自动备份" value={settings?.enabled ?? false} disabled={disabled || !settings}
          onValueChange={enabled => settings && run('正在保存备份设置…', () => saveBackupSettings({ ...settings, enabled }))} />
      </View>
      <Text variant="caption">开启时及每天首次启动时备份，每天最多一次。卸载应用会清除本机备份。</Text>
      {settings?.enabled && (
        <View style={styles.row}>
          <Text variant="caption" style={styles.fill}>备份后保留最近</Text>
          {retentionOptions.map(keep => (
            <TouchableOpacity key={keep} disabled={disabled} accessibilityRole="radio"
              accessibilityState={{ checked: keep === settings.keep }}
              onPress={() => run('正在保存备份设置…', () => saveBackupSettings({ ...settings, keep }))}>
              <Text style={keep === settings.keep ? styles.selected : styles.option}>{keep} 份</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {warning ? <Text variant="caption" style={styles.danger} onPress={reload}>{warning} 点击重试</Text> : null}
      <TouchableOpacity onPress={() => setExpanded(!expanded)} disabled={!backups.length || disabled}>
        <Text style={styles.link}>本机备份（{backups.length}）{backups.length ? (expanded ? '收起' : '查看') : ''}</Text>
      </TouchableOpacity>
      {expanded && backups.map(file => (
        <View key={file.name} style={styles.row}>
          <View style={styles.fill}>
            <Text>{file.automatic ? '自动备份' : file.upgrade ? '升级前备份' : '恢复前备份'}</Text>
            <Text variant="caption">{file.date.toLocaleString()}</Text>
          </View>
          <TouchableOpacity disabled={disabled} onPress={() => run('正在检查备份…', () => restore(localBackupUri(file.name), file.name))}>
            <Text style={styles.link}>恢复</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={disabled} onPress={() => run('正在管理备份…', async () => {
            if (await confirm('删除本机备份', `${file.name}\n删除后无法找回。`, '删除')) await deleteLocalBackup(file.name);
          })}>
            <Text style={styles.danger}>删除</Text>
          </TouchableOpacity>
        </View>
      ))}
      <Modal visible={!!progress} transparent onRequestClose={() => {}}>
        <View style={styles.overlay}>
          <ActivityIndicator color="white" />
          <Text style={styles.buttonText}>{progress}</Text>
        </View>
      </Modal>
    </Card>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, margin: 8, gap: 10 },
  title: { fontSize: 16, fontWeight: 'bold' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fill: { flex: 1 },
  button: { flex: 1, padding: 12, borderRadius: 6, alignItems: 'center', backgroundColor: theme.colors.primary },
  buttonText: { color: 'white', fontSize: 14, fontWeight: '600' },
  link: { color: theme.colors.primary, paddingVertical: 6 },
  selected: { color: 'white', backgroundColor: theme.colors.primary, padding: 6, borderRadius: 6 },
  option: { color: theme.colors.primary, padding: 6 },
  danger: { color: '#B42318', paddingVertical: 6 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.65)' },
});
