import React, { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/base/Text';
import { databaseService } from '@/services/database/DatabaseService';
import { runTerminalCommand } from '@/services/database/terminal';
import { useFinance } from '@/contexts/FinanceContext';

const examples = [
  ['表清单', "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;"],
  ['交易字段', 'PRAGMA table_info(transactions);'],
  ['最近 5 笔', 'SELECT id, date, name, amount FROM transactions ORDER BY date DESC, id DESC LIMIT 5;'],
];

function confirmWrite(sql: string) {
  return new Promise<boolean>(resolve => Alert.alert('确认修改本机账本？',
    `请先备份。直接写入可能影响账目，无法在此撤销。\n\n${sql}`, [
      { text: '取消', style: 'cancel', onPress: () => resolve(false) },
      { text: '执行写入', style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: false }));
}

export function SqlTerminal() {
  const { refreshAllData } = useFinance();
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [index, setIndex] = useState(-1);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const results = useRef<ScrollView>(null);
  const execute = async () => {
    if (running.current || !input.trim()) return;
    running.current = true;
    setBusy(true);
    try {
      const result = await runTerminalCommand(databaseService, input, confirmWrite);
      if (!result) return;
      setHistory(prev => [input, ...prev.filter(item => item !== input)].slice(0, 30));
      setIndex(-1);
      setError('');
      setOutput([result.summary, ...result.rows.map(row => Object.entries(row)
        .map(([key, value]) => `${key}: ${value == null ? 'NULL' : String(value)}`).join('\n'))].join('\n\n'));
      results.current?.scrollTo({ y: 0, animated: false });
      if (result.changed) {
        setInput('');
        await refreshAllData();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '执行失败');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  function recall(next: number) {
    setIndex(next);
    setInput(history[next] ?? '');
  }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.page}>
      <View style={s.line}>
        <Pressable accessibilityLabel="返回" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/settings')}>
          <Ionicons name="arrow-back" color="white" size={24} />
        </Pressable>
        <Text style={s.title}>SQL 终端</Text>
        <Text style={s.prompt}>本机 · SQLite</Text>
      </View>
      <View style={s.line}>
        {examples.map(([label, sql]) => <Pressable key={label} disabled={busy} style={s.chip}
          onPress={() => { setInput(sql); setIndex(-1); }}>
          <Text style={s.prompt}>{label}</Text>
        </Pressable>)}
      </View>
      <ScrollView style={s.results} ref={results} keyboardShouldPersistTaps="handled">
        <Text selectable style={[s.code, !!error && s.error]}>
          {error || output || '输入一条 SQL 或选择上方示例。\n最多显示 100 行，写入前请先备份。'}
        </Text>
      </ScrollView>
      <TextInput accessibilityLabel="SQL 命令" value={input} onChangeText={text => { setInput(text); setIndex(-1); }}
        editable={!busy} multiline autoCapitalize="none" autoCorrect={false} style={[s.code, s.editor]}
        placeholder="SELECT …" placeholderTextColor="#92A5C0" />
      <View style={s.line}>
        <Pressable disabled={busy || index + 1 >= history.length} style={s.chip} onPress={() => recall(index + 1)}>
          <Text style={s.prompt}>上一条</Text>
        </Pressable>
        <Pressable disabled={busy || index < 0} style={s.chip} onPress={() => recall(index - 1)}>
          <Text style={s.prompt}>下一条</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy || !input.trim()} style={[s.chip, s.run]} onPress={execute}>
          <Text style={{ color: '#092231', fontWeight: '600' }}>{busy ? '执行中…' : '执行'}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, padding: 16, gap: 12, backgroundColor: '#0C1522' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { flex: 1, color: 'white', fontSize: 20, fontWeight: '600' },
  prompt: { color: '#80EACA', fontSize: 14 },
  results: { flex: 1 },
  code: { color: '#DAE6F9', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 14, lineHeight: 21 },
  editor: { backgroundColor: '#162538', minHeight: 88, maxHeight: 160, padding: 10, borderRadius: 8, textAlignVertical: 'top' },
  error: { color: '#FFABAB' },
  chip: { backgroundColor: '#1B3047', minHeight: 42, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  run: { flex: 1, backgroundColor: '#80EACA' },
});
