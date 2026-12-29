import React, { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from '@/components/base/Text';
import { monthKey, shiftMonth, type Period } from '@/services/business/insights';
import { ReportAction, ReportStatus, ui } from '../reports/ReportUI';

interface Notes { note: string; goal: string }
const storageKey = (period: Period) => `finance.review.v1.${monthKey(period)}`;

async function readNotes(key: string): Promise<Notes> {
  const raw = await AsyncStorage.getItem(key);
  if (raw == null) return { note: '', goal: '' };
  const parsed = JSON.parse(raw);
  if (typeof parsed?.note !== 'string' || typeof parsed?.goal !== 'string') throw new Error('复盘笔记格式错误');
  return parsed;
}

interface Props { period: Period; onNext: () => void; onBack: () => void }

export function Reflection({ period, onNext, onBack }: Props) {
  const key = storageKey(period);
  const previousKey = storageKey(shiftMonth(period, -1));
  const [notes, setNotes] = useState<Notes>();
  const [previousGoal, setPreviousGoal] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setNotes(undefined);
    readNotes(key).then(value => {
      if (active) setNotes(value);
    }).catch(() => { if (active) setFailed(true); });
    readNotes(previousKey).then(value => {
      if (active) setPreviousGoal(value.goal);
    }).catch(() => { if (active) setPreviousGoal(''); });
    return () => { active = false; };
  }, [key, previousKey, attempt]);

  if (!notes) return <ReportStatus failed={failed} reload={() => setAttempt(value => value + 1)} />;

  const save = async (proceed: () => void) => {
    if (saving) return;
    setSaveError(false);
    setSaving(true);
    try {
      await AsyncStorage.setItem(key, JSON.stringify(notes));
      proceed();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={ui.card}>
      <Text style={ui.heading}>给下个月的自己</Text>
      {!!previousGoal && <Text style={ui.hint}>上月定的目标：{previousGoal}</Text>}
      <Text style={ui.amount}>哪些钱花得值？哪些想调整？</Text>
      <TextInput accessibilityLabel="本月复盘笔记" style={styles.field} multiline maxLength={2000}
        placeholder="例如：周末聚餐值得保留，但临时外卖比预想多。" placeholderTextColor="#687487"
        editable={!saving} value={notes.note} onChangeText={note => setNotes({ ...notes, note })} />
      <Text style={ui.amount}>下月试一个能检查的小目标</Text>
      <TextInput accessibilityLabel="下月目标" style={styles.field} multiline maxLength={500}
        placeholder="例如：每周带饭两次，月底看看餐费变化。" placeholderTextColor="#687487"
        editable={!saving} value={notes.goal} onChangeText={goal => setNotes({ ...notes, goal })} />
      <Text style={ui.note}>笔记与目标只保存在本设备或浏览器。下次复盘时可以回看目标。</Text>
      {saveError && <Text accessibilityRole="alert" style={ui.warn}>未能保存笔记，请检查本地存储后重试。</Text>}
      <ReportAction primary disabled={saving} title={saving ? '保存中…' : '保存并规划下月'} onPress={() => save(onNext)} />
      <ReportAction disabled={saving} title="保存并回看账单" onPress={() => save(onBack)} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { minHeight: 112, borderRadius: 12, padding: 12, backgroundColor: '#F0F5FA',
    color: '#193C50', fontSize: 16, lineHeight: 23, textAlignVertical: 'top' },
});
