import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { readActivity, undoImport, type Activity } from '@/services/business/ledger';
import theme from '@/theme';

const labels = { INSERT: '新增', UPDATE: '修改', DELETE: '删除' };
const sources: Record<string, string> = { manual: '手动', legacy: '历史', assistant: '助手', image: '截图' };

export default function ActivityScreen() {
  const { databaseService, isReady } = useDatabaseSetup();
  const [rows, setRows] = useState<Activity[]>();
  const [confirmation, setConfirmation] = useState<string>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useFocusEffect(useCallback(() => {
    if (!isReady) return;
    readActivity(databaseService).then(setRows).catch(() => setMessage('读取失败，请稍后再试'));
  }, [databaseService, isReady]));
  const groups = new Map<string, Activity[]>();
  for (const a of rows ?? []) {
    if (a.source !== 'image' || !a.batchId) continue;
    const batch = groups.get(a.batchId) ?? [];
    batch.push(a);
    groups.set(a.batchId, batch);
  }
  async function undo(batch: string, count: number) {
    if (busy) return;
    setBusy(true);
    try {
      await undoImport(databaseService, batch, count);
      setMessage(`已撤销 ${count} 笔导入`);
      setRows(await readActivity(databaseService));
    } catch (err) { setMessage(err instanceof Error ? err.message : '撤销失败'); }
    finally { setConfirmation(undefined); setBusy(false); }
  }
  return <PageTemplate title="操作记录">
    <View style={{ padding: 16, gap: 12 }}>
      <Text style={s.note}>最近 200 次变更 · 来源为最初录入方式。仅可撤销完整且未修改的截图批次。</Text>
      {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
      {[...groups].filter(([, batch]) => batch.every(r => r.action === 'INSERT')).map(([id, batch]) =>
        <Card key={id}>
          <Text variant="subtitle">截图导入 · {batch.length} 笔</Text>
          <Text style={s.note}>{batch.map(r => `${r.name} ¥${r.amount}`).join('、')}</Text>
          {confirmation === id ? <>
            <Text>确认删除这 {batch.length} 笔交易？删除后无法恢复。</Text>
            <View style={s.row}>
              <Pressable disabled={busy} onPress={() => setConfirmation(undefined)}><Text>取消</Text></Pressable>
              <Pressable disabled={busy} onPress={() => undo(id, batch.length)}><Text style={s.danger}>确认撤销</Text></Pressable>
            </View>
          </> : <Pressable onPress={() => setConfirmation(id)}><Text style={s.danger}>撤销本批次</Text></Pressable>}
        </Card>)}
      <Card>
        {rows?.length === 0 && <Text>暂时没有变更</Text>}
        {rows?.map(a => <View key={a.id} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text>{labels[a.action]} · {a.name}</Text>
            <Text variant="caption" style={s.note}>{new Date(a.changedAt.replace(' ', 'T') + 'Z').toLocaleString()} · {sources[a.source] ?? a.source} #{a.transactionId}</Text>
          </View>
          <Text>¥{a.amount.toFixed(2)}</Text>
        </View>)}
      </Card>
    </View>
  </PageTemplate>;
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  note: { color: theme.colors.textSecondary, lineHeight: 20, marginVertical: 6 },
  danger: { color: theme.colors.danger, paddingVertical: 10 },
});
