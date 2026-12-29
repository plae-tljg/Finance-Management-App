import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { Text } from '@/components/base/Text';
import { Card } from '@/components/base/Card';
import { PageTemplate } from '@/components/base/PageTemplate';
import { AIProviderList } from '@/components/settings/AIProviderList';
import theme from '@/theme';

export default function AIConfigScreen() {
  return (
    <PageTemplate title="AI 配置" scrollable={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: 80 }}>
        <AIProviderList />
        <Card style={styles.infoCard}>
          <Text style={styles.infoTitle}>使用说明</Text>
          <Text style={styles.infoText}>
            可选 DeepSeek、MiniMax 或自定义 OpenAI 兼容接口。请核对模型名称和权限，系统会在接口地址后追加 /chat/completions。{'\n'}
            聊天和图片可以使用不同的服务商。仅支持文本的模型请留空视觉模型。{'\n'}
            在「添加 → 图片导入」选图，确认后才会向图片服务商发送截图和分类名称。请先遮盖敏感信息并了解对方的留存与收费政策。识别后请核对草稿，再确认入账。
          </Text>
        </Card>
      </ScrollView>
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  infoCard: {
    padding: 12,
    margin: 8,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  infoText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textSecondary,
    lineHeight: 22,
  },
});
