import React, { useState } from 'react';
import {
  ActivityIndicator, Image, ScrollView, StyleSheet, TextInput, TouchableOpacity, View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/base/Text';
import { Card } from '@/components/base/Card';
import { useImageImport } from '@/hooks/useImageImport';
import { matchingBudgets } from '@/services/business/importReview';
import { PAYMENT_METHODS } from '@/services/database/schemas/Transaction';
import theme from '@/theme';

type ImportState = ReturnType<typeof useImageImport>;
type Review = ImportState['reviews'][number];
const kinds = { expense: '支出', income: '收入', transfer: '转账' } as const;

function Action({ title, onPress, disabled, primary, danger }: {
  title: string; onPress: () => void; disabled?: boolean; primary?: boolean; danger?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[s.action, primary && s.primary, disabled && s.disabled]}
    >
      <Text style={[s.actionText, primary && s.white, danger && s.error]}>{title}</Text>
    </TouchableOpacity>
  );
}

function Choices<T extends number | string | null>({ label, choices, value, select }: {
  label: string; choices: { id: T; name: string }[]; value: T; select: (id: T) => void;
}) {
  return (
    <View style={s.field}>
      <Text style={s.hint}>{label}</Text>
      <View style={s.wrap}>
        {choices.map(c => (
          <TouchableOpacity key={String(c.id)} accessibilityRole="radio" accessibilityState={{ checked: c.id === value }}
            onPress={() => select(c.id)} style={[s.chip, c.id === value && s.primary]}>
            <Text style={[s.chipText, c.id === value && s.white]}>{c.name}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function Field({ label, value, onChange, numeric, hint }: {
  label: string; value: string; onChange: (value: string) => void; numeric?: boolean; hint?: string;
}) {
  return (
    <View style={s.field}>
      <Text style={s.hint}>{label}</Text>
      <TextInput style={s.input} accessibilityLabel={label} value={value} onChangeText={onChange}
        keyboardType={numeric ? 'decimal-pad' : 'default'} placeholder={hint ?? '未知'} maxLength={240} />
    </View>
  );
}

function DraftCard({ review, context, update, readOnly }: {
  review: Review; context: ImportState['context']; update: ImportState['update']; readOnly: boolean;
}) {
  const { row, duplicate, transfer, error } = review;
  const [editing, setEditing] = useState(false);
  const edit = (change: Parameters<typeof update>[1]) => update(row.externalId, change);
  const internal = row.type === 'transfer';
  const account = (id: number | null) => context.accounts.find(a => a.id === id)?.name ?? '账户未知';
  const category = context.categories.find(c => c.id === row.categoryId)?.name ?? '分类未知';
  const budget = context.budgets.find(b => b.id === row.budgetId)?.name ?? '不关联预算';
  const unknown = { id: null, name: '未知' };
  return (
    <Card style={[s.card, row.included && s.highlight]}>
      <View style={s.line}>
        {!readOnly && (
          <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel={`选择${row.name || '草稿'}`}
            accessibilityState={{ checked: row.included }} onPress={() => edit({ included: !row.included })} style={s.check}>
            <Ionicons size={25} name={row.included ? 'checkbox' : 'square-outline'} color={theme.colors.primary} />
          </TouchableOpacity>
        )}
        <View style={s.grow}>
          <Text style={s.title}>{row.name || '名称未知'} · {row.amount || '金额未知'}</Text>
          <Text style={s.hint}>{row.date || '日期未知'} {row.time || '时间未知'} · {row.type ? kinds[row.type] : '类型未知'}</Text>
        </View>
        {!readOnly && <Action title={editing ? '收起' : '编辑'} onPress={() => setEditing(!editing)} />}
      </View>
      <Text style={s.detail}>
        {internal ? `${account(row.accountId)} → ${account(row.toAccountId)} · 手续费 ${row.fee || '0'}`
          : `${category} · ${account(row.accountId)} · ${budget}`}
        {'\n'}支付方式：{row.paymentMethod ?? '未知'}{row.description ? ` · ${row.description}` : ''}
      </Text>
      {!!duplicate && <Text style={s.error}>疑似重复：{duplicate}，请核实是否为不同交易。</Text>}
      {transfer && <Text style={s.notice}>可能是本人账户间转账，请核对两端，避免将一笔转账重复记为收支。</Text>}
      {!!error && <Text style={s.error}>{error}</Text>}
      {editing && !readOnly && (
        <>
          <Choices label="交易类型" value={row.type}
            choices={(Object.keys(kinds) as (keyof typeof kinds)[]).map(id => ({ id, name: kinds[id] }))}
            select={type => edit({ type })} />
          <View style={s.line}>
            <Field label="名称" value={row.name} onChange={name => edit({ name })} />
            <Field label="金额" value={row.amount} numeric onChange={amount => edit({ amount })} />
          </View>
          <View style={s.line}>
            <Field label="日期" value={row.date} hint="YYYY-MM-DD" onChange={date => edit({ date })} />
            <Field label="时间（可选）" value={row.time} hint="HH:MM" onChange={time => edit({ time })} />
          </View>
          {!internal && <Choices label="分类（必选）" value={row.categoryId}
            choices={[unknown, ...context.categories.filter(c => c.type === row.type)]}
            select={categoryId => edit({ categoryId })} />}
          <Choices label={internal ? '转出账户' : '记账账户（可选）'} value={row.accountId}
            choices={[unknown, ...context.accounts]} select={accountId => edit({ accountId })} />
          {internal ? (
            <>
              <Choices label="转入账户" value={row.toAccountId}
                choices={[unknown, ...context.accounts.filter(a => a.id !== row.accountId)]}
                select={toAccountId => edit({ toAccountId })} />
              <Field label="手续费（可选）" value={row.fee} hint="0" numeric onChange={fee => edit({ fee })} />
            </>
          ) : (
            <Choices label="预算（按日期、分类和账户匹配）" value={row.budgetId}
              choices={[{ id: null, name: '不关联' }, ...matchingBudgets(row, context)]}
              select={budgetId => edit({ budgetId })} />
          )}
          <Choices<string | null> label="支付方式（可选）" value={row.paymentMethod}
            choices={[unknown, ...PAYMENT_METHODS.map(id => ({ id, name: id }))]}
            select={paymentMethod => edit({ paymentMethod })} />
          <Field label="备注" value={row.description} hint="可选" onChange={description => edit({ description })} />
        </>
      )}
    </Card>
  );
}

function SelectImages({ state }: { state: ImportState }) {
  const { provider, images, reviews } = state;
  return (
    <>
      <Card style={s.card}>
        <Text style={s.title}>账单截图识别</Text>
        <Text style={s.detail}>请先遮盖卡号、证件号和无关信息。选图后可预览，确认发送前图片留在本机。</Text>
        <Action title={images.length ? '重新选择截图' : '选择账单截图'} onPress={state.pickImages} />
        <Text style={s.hint}>JPEG、PNG 或 WebP，每次最多 6 张、共 15 MB。</Text>
        {!!images.length && (
          <>
            <ScrollView horizontal>
              {images.map((uri, index) => <Image key={index} source={{ uri }} style={s.image} />)}
            </ScrollView>
            <Action title="移除图片" onPress={state.clearImages} />
          </>
        )}
      </Card>
      <Card style={s.card}>
        <Text style={s.title}>接收方</Text>
        <Text selectable style={s.detail}>{provider
          ? `${provider.name} · ${provider.imageModelName}\n${provider.baseUrl}/chat/completions`
          : '尚无可用的视觉模型，请配置密钥并选择「用于图片」。'}</Text>
        <Action title="AI 配置" onPress={() => router.push('/settings/ai-config')} />
        {!!images.length && (
          <>
            <Text style={s.detail}>
              将发送所选 {images.length} 张完整图片和启用的分类名称、类型。服务商可能留存内容并收费，请确认已了解其隐私政策。识别结果将作为可编辑草稿保存在本机，草稿不含原图或密钥。确认入账后才会写入账本。
            </Text>
            <Action primary disabled={!provider} title={`同意并发送 ${images.length} 张图片`} onPress={state.sendImages} />
          </>
        )}
      </Card>
      {!!reviews.length && <Action title={`返回待审核草稿（${reviews.length}）`} onPress={() => {
        state.clearImages();
        state.setStep('review');
      }} />}
    </>
  );
}

export function ImageImport({ onSubmit }: { onSubmit: () => void }) {
  const state = useImageImport();
  const { step, reviews, selected, error, message, setStep } = state;
  const review = step === 'review';
  const canSubmit = !!selected.length && !selected.some(r => r.error) && !state.saveError;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
      {!!error && <Card style={s.card}><Text style={s.error}>{error}</Text></Card>}
      {step === 'loading' && (error ? <Action title="重新读取" onPress={state.reload} /> : <ActivityIndicator />)}
      {step === 'select' && <SelectImages state={state} />}
      {(step === 'analyzing' || step === 'importing') && (
        <Card style={s.card}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={s.title}>{step === 'analyzing' ? state.status : `入账中 ${state.progress}/${selected.length}`}</Text>
          {step === 'analyzing' && (
            <>
              {!!state.preview && <Text style={s.detail}>{state.preview}</Text>}
              <Action title="停止识别" onPress={state.cancelRequest} />
              <Text style={s.hint}>停止后无法撤回已发送的内容。</Text>
            </>
          )}
        </Card>
      )}
      {(review || step === 'confirm' || step === 'discard') && (
        <>
          <Card style={s.card}>
            <Text style={s.title}>{review ? `待审核 ${reviews.length} 笔 · 已选 ${selected.length} 笔`
              : step === 'confirm' ? `最后核对 ${selected.length} 笔` : `删除 ${selected.length} 笔本地草稿？`}</Text>
            {review && !!message && <Text style={s.detail}>{message}</Text>}
            {state.saveError && <Action danger title="草稿保存失败，点击重试" onPress={state.retrySave} />}
            {review ? (
              <>
                <Text style={s.hint}>
                  修改自动保存在本机。请核对分类、账户及支付方式，可能已应用默认设置或商户规则。预算可选；时间留空按当地 12:00 入账。
                </Text>
                <View style={s.wrap}>
                  <Action title="选中无异常项" onPress={() => state.selectSafe(true)} />
                  <Action title="取消全选" onPress={() => state.selectSafe(false)} />
                  <Action title="追加截图" onPress={() => setStep('select')} />
                </View>
              </>
            ) : (
              <Text style={s.detail}>{step === 'discard' ? '删除后无法恢复，已入账的交易不受影响。'
                : `其中 ${selected.filter(r => r.duplicate).length} 笔疑似重复，${selected.filter(r => r.transfer).length} 笔可能为转账。确认后将全部入账。`}</Text>
            )}
          </Card>
          {(review ? reviews : selected).map(r => (
            <DraftCard key={r.row.externalId} review={r} context={state.context} update={state.update} readOnly={!review} />
          ))}
          {review ? (
            <>
              <Action primary title={`核对选中记录（${selected.length}）`} disabled={!canSubmit} onPress={() => setStep('confirm')} />
              <Action danger title="删除选中草稿" disabled={!selected.length} onPress={() => setStep('discard')} />
            </>
          ) : (
            <>
              <Action title="返回修改" onPress={() => setStep('review')} />
              {step === 'discard' ? <Action danger title="确认删除草稿" onPress={state.discard} />
                : <Action primary disabled={!canSubmit} title="已核对，确认入账" onPress={state.confirm} />}
            </>
          )}
        </>
      )}
      {step === 'done' && (
        <Card style={s.card}>
          <Text style={s.title}>{message}</Text>
          <Action primary title="完成" onPress={onSubmit} />
          <Action title="继续导入" onPress={() => setStep('select')} />
        </Card>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  body: { gap: 12, paddingVertical: 8, paddingBottom: 70 },
  card: { padding: 14, gap: 10, borderWidth: 1, borderColor: theme.colors.borderLight },
  highlight: { borderColor: theme.colors.primary },
  title: { fontSize: theme.fontSize.md, fontWeight: '600', color: theme.colors.text },
  detail: { fontSize: theme.fontSize.sm, lineHeight: 21, color: theme.colors.text },
  hint: { fontSize: theme.fontSize.xs, lineHeight: 18, color: theme.colors.textSecondary },
  notice: { fontSize: theme.fontSize.sm, lineHeight: 20, color: theme.colors.primary },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  grow: { flex: 1 },
  field: { flexGrow: 1, flexShrink: 1, gap: 4 },
  input: { fontSize: theme.fontSize.sm, color: theme.colors.text, borderRadius: 8, padding: 9, borderWidth: 1, borderColor: theme.colors.border },
  action: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, minHeight: 42, borderRadius: 8, backgroundColor: theme.colors.surfaceDark },
  actionText: { color: theme.colors.primary, fontSize: theme.fontSize.sm, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  image: { width: 100, height: 150, marginRight: 8, borderRadius: 6, resizeMode: 'contain' },
  check: { paddingVertical: 8, paddingRight: 4 },
  chip: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: theme.colors.surfaceDark },
  chipText: { color: theme.colors.text, fontSize: theme.fontSize.sm },
  primary: { backgroundColor: theme.colors.primary },
  white: { color: theme.colors.white },
  error: { color: theme.colors.danger, fontSize: theme.fontSize.sm, lineHeight: 20 },
});
