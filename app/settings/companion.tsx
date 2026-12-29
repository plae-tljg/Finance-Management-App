import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Card } from '@/components/base/Card';
import { defaults, frequencyMinutes, invitation, isQuiet } from '@/components/companion/companion';
import { ThoughtBubble } from '@/components/companion/ThoughtBubble';
import { useCompanion } from '@/components/companion/useCompanion';
import { Whale, useReducedMotion } from '@/components/companion/Whale';
import theme from '@/theme';

function Choices<T extends string>({ label, options, value, onChange }: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.options}>
        {(Object.keys(options) as T[]).map(key => (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityLabel={`${label}：${options[key]}`}
            accessibilityState={{ checked: key === value }}
            onPress={() => onChange(key)}
            style={[styles.option, key === value && styles.selected]}
          >
            <Text style={[styles.choice, key === value && styles.selectedText]}>{options[key]}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

function Hour({ label, value, onChange }: { label: string; value: number; onChange: (hour: number) => void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}提前一小时`}
          style={styles.step} onPress={() => onChange((value + 23) % 24)}>
          <Ionicons name="remove" size={20} color={theme.colors.primaryDark} />
        </Pressable>
        <Text style={styles.hour}>{String(value).padStart(2, '0')}:00</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}推迟一小时`}
          style={styles.step} onPress={() => onChange((value + 1) % 24)}>
          <Ionicons name="add" size={20} color={theme.colors.primaryDark} />
        </Pressable>
      </View>
    </View>
  );
}

export default function CompanionSettings() {
  const { prefs, ready, update, storageError } = useCompanion();
  const still = useReducedMotion(prefs.reduceMotion);
  const quiet = isQuiet(prefs, new Date().getHours());
  const expression = prefs.expression === 'auto' ? (quiet ? 'sleepy' : 'happy') : prefs.expression;
  const preview = prefs.speech && !quiet && prefs.display === 'full';

  return (
    <PageTemplate title="鲸鱼伙伴" onBack={() => router.canGoBack() ? router.back() : router.replace('/options')}>
      {!ready ? <ActivityIndicator /> : (
        <View style={styles.content}>
          <Pressable style={styles.preview} accessibilityRole="button" accessibilityLabel="小鲸，打开财务秘书"
            onPress={() => router.push('/assistant' as Href)}>
            <Whale character={prefs.character} size={84} expression={expression} still={still} facingRight />
            <View style={styles.greeting}>
              {preview
                ? <ThoughtBubble text={invitation[prefs.personality]} placement="beside" onLeft still />
                : <Text style={styles.name}>小鲸</Text>}
            </View>
            <Ionicons name="chevron-forward" size={20} color="#13688B" />
          </Pressable>
          {storageError && <Text style={styles.error} accessibilityRole="alert">设备存储不可用，更改可能只在本次使用时生效。</Text>}
          <Card style={styles.card}>
            <Choices label="伙伴形象" value={prefs.character} onChange={character => update({ character })}
              options={{ waitress: '鲸娘 · 服务生', whale: '小蓝鲸' }} />
            <Choices label="显示方式" value={prefs.display} onChange={display => update({ display })}
              options={{ full: '正常', mini: '迷你', hidden: '隐藏' }} />
            <Text style={styles.copy}>
              小鲸会出现在首页和详情页。轻点打开财务秘书，按住半秒后松开进入设置。拖动后会自动靠边并记住位置。迷你模式下不显示日常气泡。
            </Text>
            <Pressable accessibilityRole="button" style={styles.reset} onPress={() => update({ position: defaults.position })}>
              <Ionicons name="locate-outline" color={theme.colors.primaryDark} size={18} />
              <Text style={styles.link}>恢复到右下角</Text>
            </Pressable>
            <Choices label="表情" value={prefs.expression} onChange={expression => update({ expression })}
              options={{ auto: '自动', smile: '微笑', happy: '开心', curious: '好奇', sleepy: '困困' }} />
            <Toggle label="减少动态效果" value={prefs.reduceMotion} onChange={reduceMotion => update({ reduceMotion })} />
            <Text style={styles.copy}>系统开启减少动态效果时，小鲸也会保持静止。</Text>
          </Card>
          <Card style={styles.card}>
            <Toggle label="显示消息气泡" value={prefs.speech} onChange={speech => update({ speech })} />
            <Text style={styles.copy}>气泡根据本月的记账情况在本地生成，不调用 AI，也不会显示金额或账户名。</Text>
            {prefs.speech && (
              <>
                <Choices label="性格" value={prefs.personality} onChange={personality => update({ personality })}
                  options={{ gentle: '温柔', playful: '活泼', brief: '简洁' }} />
                <Choices label="消息间隔" value={prefs.frequency} onChange={frequency => update({ frequency })}
                  options={{
                    often: `${frequencyMinutes.often} 分钟`,
                    normal: `${frequencyMinutes.normal} 分钟`,
                    rarely: `${frequencyMinutes.rarely} 分钟`,
                  }} />
                <Toggle label="免打扰时段" value={prefs.quiet} onChange={quiet => update({ quiet })} />
                {prefs.quiet && (
                  <>
                    <Hour label="开始时间" value={prefs.quietStart} onChange={quietStart => update({ quietStart })} />
                    <Hour label="结束时间" value={prefs.quietEnd} onChange={quietEnd => update({ quietEnd })} />
                    <Text style={styles.copy}>
                      {prefs.quietStart === prefs.quietEnd ? '起止时间相同，全天不显示气泡。'
                        : `按设备当地时间，${prefs.quietStart > prefs.quietEnd ? '跨夜' : '在此期间'}暂停气泡，仍可轻点小鲸打开财务秘书。`}
                    </Text>
                  </>
                )}
              </>
            )}
          </Card>
        </View>
      )}
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 12 },
  preview: {
    backgroundColor: '#E0EBFF', padding: 12, flexDirection: 'row',
    alignItems: 'center', gap: 12, borderRadius: 20,
  },
  greeting: { flex: 1, alignItems: 'flex-start', marginLeft: 10 },
  name: { fontSize: 21, fontWeight: '700', color: '#123A58' },
  copy: { color: theme.colors.textSecondary, fontSize: 14, lineHeight: 21 },
  card: { gap: 12, borderRadius: 16 },
  error: { backgroundColor: '#FFF3E1', padding: 10, borderRadius: 10, color: '#8F3600' },
  group: { gap: 8 },
  label: { fontSize: 16, fontWeight: '600', color: theme.colors.text },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  option: {
    backgroundColor: '#EAF0F6', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 12, justifyContent: 'center', alignItems: 'center', flexGrow: 1,
  },
  selected: { backgroundColor: '#11688B' },
  selectedText: { color: theme.colors.white, fontWeight: '600' },
  choice: { fontSize: 14, color: '#234B60' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', minHeight: 44 },
  controls: { flexDirection: 'row', alignItems: 'center' },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF0F6', borderRadius: 12 },
  hour: { textAlign: 'center', paddingHorizontal: 12, color: theme.colors.text, fontSize: 16, fontVariant: ['tabular-nums'] },
  reset: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  link: { fontSize: 14, color: theme.colors.primaryDark },
});
