import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useCategoryService } from '@/services/business/CategoryService';
import { useAccountService } from '@/services/business/AccountService';
import { getPreferences, savePreferences, type Preferences } from '@/services/business/preferences';
import { defaultFundingAccount, type Account } from '@/services/database/schemas/Account';
import type { Category } from '@/services/database/schemas/Category';
import { PAYMENT_METHODS } from '@/services/database/schemas/Transaction';
import theme from '@/theme';

function Choice({ label, selected, press }: { label: string; selected?: boolean; press: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={press}
    style={[s.choice, selected && s.selected]}>
    <Text style={{ color: selected ? '#fff' : theme.colors.primary }}>{label}</Text>
  </Pressable>;
}

export default function PreferencesScreen() {
  const { databaseService, isReady } = useDatabaseSetup();
  const categories = useCategoryService(databaseService);
  const accounts = useAccountService(databaseService);
  const [p, set] = useState<Preferences>();
  const [cats, setCats] = useState<Category[]>([]);
  const [funds, setFunds] = useState<Account[]>([]);
  const [keyword, setKeyword] = useState('');
  const [name, setName] = useState('');
  const [day, setDay] = useState('1');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isReady) return;
    Promise.all([getPreferences(), categories.getActiveCategories(), accounts.getActiveAccounts()])
      .then(([pref, cs, as]) => { set(pref); setCats(cs); setFunds(as); })
      .catch(() => setMessage('读取偏好失败，请重新打开。'));
  }, [isReady, categories, accounts]);

  function change(fields: Partial<Preferences>) {
    set(current => current && ({ ...current, ...fields }));
    setMessage('有更改，请保存偏好');
  }
  function rule(categoryId: number) {
    const key = keyword.trim();
    if (!key || !p) return setMessage('请先填写商户关键词');
    change({ merchantRules: [{ keyword: key, categoryId }, ...p.merchantRules.filter(r => r.keyword !== key)] });
    setKeyword('');
  }
  function remind() {
    const d = Number(day);
    if (!name.trim() || !Number.isInteger(d) || d < 1 || d > 31) return setMessage('请输入事项和 1–31 日');
    change({ reminders: [...p?.reminders ?? [], { name: name.trim(), day: d, type }] });
    setName('');
  }
  async function save() {
    if (busy || !p) return;
    setBusy(true);
    try { await savePreferences(p); setMessage('已保存到此设备'); }
    catch { setMessage('保存失败，请重试'); }
    finally { setBusy(false); }
  }
  const defaultId = defaultFundingAccount(funds, p?.defaultAccountId)?.id;
  return <PageTemplate title="记账偏好" footer={<View style={s.footer}>
    {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
    <Pressable disabled={!p || busy} style={s.save} onPress={save}>
      <Text style={{ color: 'white' }}>{busy ? '保存中…' : '保存偏好'}</Text>
    </Pressable>
  </View>}>
    {p && <View style={s.content} pointerEvents={busy ? 'none' : 'auto'}>
      <Card style={s.card}>
        <Text variant="subtitle">默认资金账户</Text>
        <Text style={s.note}>{p.defaultAccountId === undefined
          ? '手动记账会优先选择银行账户。如需让截图和秘书草稿也使用该账户，请点选并保存。'
          : '账户代表资金来源，支付方式单独记录。每笔都可修改。'}</Text>
        <View style={s.row}>
          <Choice label="未知账户" selected={defaultId == null} press={() => change({ defaultAccountId: null })} />
          {funds.map(a => <Choice key={a.id} label={a.name} selected={defaultId === a.id}
            press={() => change({ defaultAccountId: a.id })} />)}
        </View>
        <Text variant="subtitle">默认支付方式</Text>
        <View style={s.row}>
          {[null, ...PAYMENT_METHODS].map(m => <Choice key={m ?? 'none'} label={m ?? '留空'}
            selected={(p.defaultPaymentMethod ?? null) === m} press={() => change({ defaultPaymentMethod: m })} />)}
        </View>
      </Card>
      <Card style={s.card}>
        <Text variant="subtitle">商户分类规则</Text>
        <Text style={s.note}>输入关键词，再轻点分类即可添加或替换规则。新规则优先。</Text>
        <TextInput style={s.input} placeholder="例如：瑞幸" value={keyword} onChangeText={setKeyword} />
        {!!keyword.trim() && <View style={s.row}>{cats.map(c => <Choice key={c.id}
          label={`${c.name}${c.type === 'income' ? ' · 收入' : ''}`} press={() => rule(c.id)} />)}</View>}
        {p.merchantRules.map((r, i) => <View key={r.keyword} style={s.row}>
          <Text style={s.item}>{r.keyword} → {cats.find(c => c.id === r.categoryId)?.name ?? '分类不可用'}</Text>
          <Choice label="移除" press={() => change({ merchantRules: p.merchantRules.filter((_, j) => i !== j) })} />
        </View>)}
      </Card>
      <Card style={s.card}>
        <Text variant="subtitle">每月提醒</Text>
        <Text style={s.note}>到期后在待处理事项中检查同名收支。短月按月末提醒，不会自动入账。</Text>
        <TextInput style={s.input} value={name} onChangeText={setName} placeholder="例如：房租" />
        <View style={s.row}>
          <Text>每月</Text>
          <TextInput accessibilityLabel="每月提醒日期" style={s.input} value={day} onChangeText={setDay}
            maxLength={2} keyboardType="number-pad" />
          <Text>日</Text>
          <Choice label="支出" selected={type === 'expense'} press={() => setType('expense')} />
          <Choice label="收入" selected={type === 'income'} press={() => setType('income')} />
          <Choice label="添加" press={remind} />
        </View>
        {p.reminders?.map((r, i) => <View key={i} style={s.row}>
          <Text style={s.item}>{r.day} 日 · {r.name} · {r.type === 'expense' ? '支出' : '收入'}</Text>
          <Choice label="移除" press={() => change({ reminders: p.reminders?.filter((_, j) => i !== j) })} />
        </View>)}
      </Card>
      <Text style={s.note}>偏好仅保存在当前手机或浏览器，不随账本同步。</Text>
    </View>}
  </PageTemplate>;
}

const s = StyleSheet.create({
  content: { padding: 16, gap: 14 }, card: { gap: 12 }, note: { color: theme.colors.textSecondary, lineHeight: 21 },
  item: { flex: 1 }, row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  choice: { backgroundColor: '#EDF4FF', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  selected: { backgroundColor: theme.colors.primary },
  input: { borderColor: '#D5DFEC', borderWidth: 1, borderRadius: 10, padding: 12, minWidth: 50, color: theme.colors.text },
  footer: { padding: 12, gap: 6, backgroundColor: theme.colors.surface },
  save: { borderRadius: 12, padding: 14, alignItems: 'center', backgroundColor: theme.colors.primary },
});
