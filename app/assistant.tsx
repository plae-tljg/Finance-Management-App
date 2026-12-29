import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { Bubble, Button, primary, styles as ui, Welcome } from '@/components/assistant/Chat';
import { useSecretary } from '@/components/assistant/useSecretary';
import { destinations } from '@/services/assistant/types';
import { getDefaultProvider, type AIProvider } from '@/utils/aiStorage';

type Sheet = 'history' | 'clear' | 'consent' | null;
const LIMIT = 1500;

export default function AssistantScreen() {
  const { prompt } = useLocalSearchParams<{ prompt?: string }>();
  const chat = useSecretary();
  const [text, setText] = useState('');
  const [provider, setProvider] = useState<AIProvider | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [showActivity, setShowActivity] = useState(false);
  const input = useRef<TextInput>(null);
  const scroll = useRef<ScrollView>(null);
  const messages = chat.current?.messages ?? [];
  const canSend = !chat.busy && !!text.trim();

  useEffect(() => {
    if (typeof prompt === 'string') setText(prompt.slice(0, LIMIT));
  }, [prompt]);
  useFocusEffect(useCallback(() => {
    let focused = true;
    getDefaultProvider().then(p => {
      if (focused && p?.apiKey && p.baseUrl && p.modelName) setProvider(p);
    }).catch(() => { if (focused) setProvider(null); });
    return () => {
      focused = false;
      setSheet(null);
      setProvider(null);
    };
  }, []));

  function send(online = false) {
    if (!canSend || (online && !provider)) return;
    Keyboard.dismiss();
    setSheet(null);
    setText('');
    void chat.send(text, online && provider ? provider : undefined);
  }

  function select(id: string) {
    chat.choose(id);
    setSheet(null);
    setText('');
  }

  function openSheet(name: Sheet) {
    Keyboard.dismiss();
    setSheet(name);
  }

  const last = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (!last) return;
    const frame = requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [last, chat.thinking]);

  return (
    <SafeAreaView style={s.page}>
      <KeyboardAvoidingView style={s.column} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.header}>
          <Button compact title="返回" icon="chevron-back" disabled={chat.saving}
            onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
          <Text style={[ui.heading, s.flex]}>财务秘书</Text>
          <Button compact title="历史对话" icon="time-outline" disabled={chat.busy} onPress={() => openSheet('history')} />
          <Button compact title="新建对话" icon="create-outline" disabled={chat.busy} onPress={() => select('')} />
        </View>

        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" style={s.flex} contentContainerStyle={s.messages}>
          {!chat.ready ? <ActivityIndicator color={primary} /> : !messages.length ? (
            <Welcome prefill={value => { setText(value); input.current?.focus(); }} />
          ) : messages.map(message => (
            <Bubble key={message.id} message={message} secretary={chat} showActivity={showActivity} />
          ))}
          {chat.thinking && (
            <View style={ui.row} accessibilityLiveRegion="polite">
              <ActivityIndicator color={primary} />
              <Text style={ui.note}>{showActivity ? chat.activity.join('\n') : chat.activity[chat.activity.length - 1] || '处理中…'}</Text>
            </View>
          )}
        </ScrollView>

        <View style={s.footer}>
          {!!chat.notice && <Text style={s.warning} accessibilityLiveRegion="polite">{chat.notice}</Text>}
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
            style={s.tools} contentContainerStyle={s.actions}>
            <Button title="导入截图" icon="image-outline" disabled={chat.busy} onPress={() => router.push(destinations.image.href)} />
            <Button title={showActivity ? '收起工具' : '工具记录'} icon="list-outline" onPress={() => setShowActivity(!showActivity)} />
            <Button title="待处理" onPress={() => router.push(destinations.inbox.href as Href)} disabled={chat.busy} />
            <Button title="复盘" onPress={() => router.push(destinations.review.href as Href)} disabled={chat.busy} />
            <Button title="偏好" onPress={() => router.push(destinations.preferences.href as Href)} disabled={chat.busy} />
            <Button title="模型设置" onPress={() => router.push('/settings/ai-config')} disabled={chat.busy} />
          </ScrollView>
          <View style={s.composer}>
            <TextInput ref={input} style={s.input} multiline maxLength={LIMIT} accessibilityLabel="输入消息"
              placeholder="记一笔，或问问本月收支…" placeholderTextColor="#64758A" value={text} onChangeText={setText}
              onKeyPress={event => {
                const key = event.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean; keyCode?: number };
                if (Platform.OS === 'web' && key.key === 'Enter' && !key.shiftKey && !key.isComposing && key.keyCode !== 229) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            <View style={s.controls}>
              <Button title="询问模型" icon="cloud-outline" onPress={() => openSheet('consent')} disabled={chat.busy} />
              <View style={s.flex} />
              {chat.thinking
                ? <Button filled danger title="停止" icon="stop" onPress={chat.stop} />
                : <Button filled title={chat.saving ? '保存中' : '本地发送'} icon="arrow-up" disabled={!canSend} onPress={() => send()} />}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>

      <Modal transparent animationType="fade" visible={sheet !== null} onRequestClose={() => setSheet(null)}>
        <View style={s.overlay}>
          <View style={s.dialog}>
            <View style={ui.row}>
              <Text style={[ui.heading, s.flex]}>{sheet === 'history' ? '历史对话' : sheet === 'clear' ? '清空历史？' : '本次使用模型'}</Text>
              <Button compact title="关闭" icon="close" onPress={() => setSheet(null)} />
            </View>
            {sheet === 'history' && (
              <>
                <Text style={ui.note}>保存在本机，最多 16 个对话、每个 48 条消息。空间不足时淘汰较早记录和草稿。</Text>
                <ScrollView style={{ flexShrink: 1 }}>
                  {!chat.conversations.length && <Text style={ui.body}>还没有对话。</Text>}
                  {chat.conversations.map(c => (
                    <Pressable accessibilityRole="button" key={c.id} onPress={() => select(c.id)}
                      style={[s.history, chat.current?.id === c.id && { backgroundColor: '#ECF3FF' }]}>
                      <Text numberOfLines={1} style={ui.body}>{c.messages[0]?.text || '新对话'}</Text>
                      <Text style={ui.note}>{c.messages.length} 条消息</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={ui.row}>
                  <Button title="新建对话" filled onPress={() => select('')} />
                  <Button title="清空历史" danger onPress={() => setSheet('clear')} />
                </View>
              </>
            )}
            {sheet === 'clear' && (
              <>
                <Text style={ui.body}>将删除本机的全部对话和待确认草稿。已入账的流水会保留。</Text>
                <View style={ui.row}>
                  <Button title="取消" onPress={() => setSheet(null)} />
                  <Button title="确认清空" danger filled onPress={() => { chat.clear(); setText(''); setSheet(null); }} />
                </View>
              </>
            )}
            {sheet === 'consent' && (
              <ScrollView contentContainerStyle={{ gap: 14 }}>
                {provider ? (
                  <>
                    <Text style={ui.heading}>{provider.name} · {provider.modelName}</Text>
                    <Text style={ui.note}>{provider.baseUrl}</Text>
                    <Text style={ui.body}>同意后，将发送本次输入、当前对话最近 6 条消息的文字，以及模型请求的工具结果。这可能包括交易名称、金额、日期、支付方式、分类、预算、账户名称和余额。</Text>
                    <Text style={ui.note}>仅本轮授权，最多 4 次模型请求、5 次工具调用，可能产生费用。模型可起草交易，入账仍需你确认。</Text>
                    {!canSend && <Text style={s.warning}>请先在输入框填写消息。</Text>}
                    <Button filled title="同意并发送本次消息" disabled={!canSend} onPress={() => send(true)} />
                  </>
                ) : <Text style={ui.body}>请先配置可用的对话模型和密钥。也可以继续使用本地发送。</Text>}
                <Button title="模型设置" onPress={() => { setSheet(null); router.push('/settings/ai-config'); }} />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F7F9FD' },
  column: { width: '100%', maxWidth: 800, flex: 1, alignSelf: 'center' },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#DCE4F0' },
  messages: { flexGrow: 1, gap: 22, padding: 18 },
  footer: { gap: 10, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 6 },
  actions: { gap: 8, alignItems: 'center' },
  tools: { flexGrow: 0 },
  warning: { color: '#9B371A', fontSize: 14, lineHeight: 20 },
  composer: { backgroundColor: '#FFF', padding: 10, borderRadius: 20, gap: 8, borderWidth: 1, borderColor: '#CDD9EA' },
  input: { fontSize: 16, color: '#172841', minHeight: 44, maxHeight: 116, padding: 8, textAlignVertical: 'top' },
  controls: { flexDirection: 'row', alignItems: 'center' },
  overlay: { flex: 1, backgroundColor: 'rgba(17,33,56,0.4)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  dialog: { width: '100%', maxWidth: 470, maxHeight: '85%', backgroundColor: 'white', gap: 12, padding: 18, borderRadius: 20 },
  history: { borderRadius: 10, padding: 10 },
});
