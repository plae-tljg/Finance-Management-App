import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Text } from '@/components/base/Text';
import { Card } from '@/components/base/Card';
import { Ionicons } from '@expo/vector-icons';
import theme from '@/theme';
import {
  AIProvider,
  getProviders,
  addProvider,
  updateProvider,
  deleteProvider,
  setDefaultProvider,
  setImageProvider,
  normalizeBaseUrl,
  generateId,
} from '@/utils/aiStorage';
import { testConnection } from '@/services/business/AIService';

const EMPTY_PROVIDER: Omit<AIProvider, 'id'> = {
  name: '',
  baseUrl: '',
  apiKey: '',
  modelName: '',
  imageModelName: '',
  isImageDefault: false,
  isDefault: false,
};

const PRESETS = [
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', modelName: 'deepseek-flash', imageModelName: 'deepseek-flash' },
  { name: 'MiniMax', baseUrl: 'https://api.minimax.io/v1', modelName: 'MiniMax-M4', imageModelName: 'MiniMax-M4' },
  { name: '自定义', baseUrl: '', modelName: '', imageModelName: '' },
];

export function AIProviderList() {
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_PROVIDER);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ id: string; ok: boolean; message: string } | null>(null);

  const loadProviders = useCallback(async (action?: () => Promise<void>) => {
    setError('');
    setBusy(true);
    setTestResult(null);
    try {
      await action?.();
      setProviders(await getProviders());
      setDeletingId(null);
      setShowModal(false);
      setForm(EMPTY_PROVIDER);
    } catch {
      setError('无法读取或保存配置，请检查设备安全存储后重试。旧版密钥可能尚未迁移。');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const openAdd = () => {
    setError('');
    setEditingId(null);
    setForm(EMPTY_PROVIDER);
    setShowModal(true);
  };

  const openEdit = (provider: AIProvider) => {
    setError('');
    setEditingId(provider.id);
    setForm({
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey: '',
      modelName: provider.modelName,
      isDefault: provider.isDefault,
      imageModelName: provider.imageModelName ?? '',
      isImageDefault: provider.isImageDefault,
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    const original = providers.find(p => p.id === editingId);
    const baseUrl = normalizeBaseUrl(form.baseUrl);
    const apiKey = form.apiKey.trim() || (original?.baseUrl === baseUrl ? original.apiKey : '');
    if (!baseUrl) {
      setError('请使用 HTTPS 接口地址，不含用户名、密码、查询参数或片段。');
      return;
    }
    if (!form.name.trim() || !apiKey || !form.modelName.trim()) {
      setError('请填写名称、密钥和聊天模型。更换地址后需要重新输入密钥。');
      return;
    }
    const provider = {
      ...form, name: form.name.trim(), baseUrl, apiKey,
      modelName: form.modelName.trim(), imageModelName: form.imageModelName?.trim(),
    };
    await loadProviders(() => editingId
      ? updateProvider(editingId, provider)
      : addProvider({ id: generateId(), ...provider, isDefault: providers.length === 0 }));
  };

  const handleTest = async (provider: AIProvider) => {
    setTestingId(provider.id);
    setTestResult(null);
    const result = await testConnection(provider);
    setTestingId(null);
    setTestResult({ id: provider.id, ...result });
  };

  return (
    <Card style={styles.container}>
      <Text style={styles.title}>AI 服务商</Text>
      <Text style={styles.providerDetail}>
        {Platform.OS === 'web' ? '网页密钥仅在当前页面内存中使用，刷新后需重新输入。' : '密钥保存在设备安全存储中。'}
        {'\n'}请仅使用可信接口。闪电按钮仅发送测试问候，无法验证图片能力。
      </Text>
      {!providers.some(p => p.isImageDefault) && <Text style={styles.hint}>尚未选择图片服务。填写视觉模型并点击「用于图片」。</Text>}
      {!!error && !showModal && (
        <TouchableOpacity onPress={() => loadProviders()}>
          <Text style={styles.error}>{error} 点击重试</Text>
        </TouchableOpacity>
      )}

      {providers.map(provider => (
        <View key={provider.id}>
          <View style={styles.providerRow}>
            <View style={styles.providerInfo}>
              <View style={styles.providerHeader}>
                <Text style={styles.providerName}>{provider.name}</Text>
              </View>
              <Text style={styles.providerDetail}>聊天：{provider.modelName}</Text>
              <Text style={styles.providerDetail}>图片：{provider.imageModelName || '未配置'}</Text>
              <Text style={styles.providerDetail}>
                {provider.baseUrl}
              </Text>
              {(!provider.apiKey || !provider.baseUrl) && <Text style={styles.error}>请编辑并补全接口与密钥</Text>}
            </View>
            <View style={styles.providerActions}>
              <TouchableOpacity
                onPress={() => handleTest(provider)}
                style={styles.actionBtn}
                accessibilityLabel="测试聊天连接"
                disabled={busy || !!testingId || !provider.apiKey || !provider.baseUrl}
              >
                {testingId === provider.id ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                ) : (
                  <Ionicons name="flash" size={18} color={theme.colors.success} />
                )}
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} accessibilityLabel="编辑服务商" onPress={() => openEdit(provider)} style={styles.actionBtn}>
                <Ionicons name="pencil" size={18} color={theme.colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} accessibilityLabel="删除服务商" onPress={() => setDeletingId(provider.id)} style={styles.actionBtn}>
                <Ionicons name="trash" size={18} color={theme.colors.danger} />
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.choices}>
            {deletingId === provider.id ? (
              <>
                <TouchableOpacity disabled={busy} onPress={() => setDeletingId(null)}><Text>取消</Text></TouchableOpacity>
                <TouchableOpacity disabled={busy} onPress={() => loadProviders(() => deleteProvider(provider.id))}>
                  <Text style={styles.error}>确认删除服务商和密钥</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity disabled={busy || provider.isDefault} onPress={() => loadProviders(() => setDefaultProvider(provider.id))}>
                  <Text style={styles.addButtonText}>{provider.isDefault ? '✓ 默认聊天' : '用于聊天'}</Text>
                </TouchableOpacity>
                {!!provider.imageModelName && (
                  <TouchableOpacity disabled={busy} onPress={() => loadProviders(() => setImageProvider(provider.isImageDefault ? null : provider.id))}>
                    <Text style={styles.addButtonText}>{provider.isImageDefault ? '✓ 图片识别（点击停用）' : '用于图片'}</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
          {testResult && testResult.id === provider.id && (
            <View style={[styles.testResult, testResult.ok ? styles.testSuccess : styles.testFail]}>
              <Ionicons
                name={testResult.ok ? 'checkmark-circle' : 'close-circle'}
                size={16}
                color={testResult.ok ? theme.colors.success : theme.colors.danger}
              />
              <Text style={[styles.testResultText, { color: testResult.ok ? theme.colors.success : theme.colors.danger }]}>
                {testResult.message}
              </Text>
            </View>
          )}
        </View>
      ))}

      <TouchableOpacity disabled={busy} style={styles.addButton} onPress={openAdd}>
        <Ionicons name="add-circle-outline" size={20} color={theme.colors.primary} />
        <Text style={styles.addButtonText}>添加服务商</Text>
      </TouchableOpacity>

      <Modal visible={showModal} animationType="slide" transparent onRequestClose={() => !busy && setShowModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>
              {editingId ? '编辑服务商' : '添加服务商'}
            </Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              {!editingId && <View style={styles.choices}>
                {PRESETS.map(p => (
                  <TouchableOpacity key={p.name} onPress={() => setForm({ ...EMPTY_PROVIDER, ...p })}>
                    <Text style={styles.addButtonText}>{p.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>}
              <Text style={styles.inputLabel}>名称</Text>
              <TextInput
                style={styles.input}
                value={form.name}
                onChangeText={t => setForm(f => ({ ...f, name: t }))}
                placeholder="如：小米 MiMo"
              />
              <Text style={styles.inputLabel}>OpenAI 兼容接口地址（Base URL）</Text>
              <TextInput
                style={styles.input}
                value={form.baseUrl}
                onChangeText={t => setForm(f => ({ ...f, baseUrl: t }))}
                placeholder="https://api.example.com/v1"
                autoCapitalize="none"
              />
              <Text style={styles.inputLabel}>API Key</Text>
              <TextInput
                style={styles.input}
                value={form.apiKey}
                onChangeText={t => setForm(f => ({ ...f, apiKey: t }))}
                placeholder={editingId ? '地址不变时留空沿用现有密钥' : '输入 API 密钥'}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                secureTextEntry
              />
              <Text style={styles.inputLabel}>聊天模型</Text>
              <TextInput
                style={styles.input}
                value={form.modelName}
                onChangeText={t => setForm(f => ({ ...f, modelName: t }))}
                placeholder="mimo-v2.5"
                autoCapitalize="none"
              />
              <Text style={styles.inputLabel}>视觉模型（可选，需支持 image_url）</Text>
              <TextInput
                style={styles.input}
                value={form.imageModelName}
                onChangeText={imageModelName => setForm(f => ({ ...f, imageModelName }))}
                placeholder="仅聊天请留空"
                autoCapitalize="none"
              />
            </ScrollView>
            {!!error && <Text style={styles.error}>{error}</Text>}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn]}
                disabled={busy}
                onPress={() => { setForm(EMPTY_PROVIDER); setShowModal(false); setError(''); }}
              >
                <Text style={styles.cancelBtnText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.saveBtn]}
                onPress={handleSave}
                disabled={busy}
              >
                <Text style={styles.saveBtnText}>保存</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </Card>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 12,
    margin: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  providerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderLight,
  },
  providerInfo: {
    flex: 1,
  },
  providerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  providerName: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingVertical: 10 },
  error: { color: theme.colors.danger, fontSize: theme.fontSize.sm },
  hint: { color: theme.colors.primary, marginTop: 10, fontSize: theme.fontSize.sm },
  providerDetail: {
    fontSize: theme.fontSize.xs,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  providerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    padding: 6,
  },
  testResult: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    paddingBottom: 2,
  },
  testSuccess: {},
  testFail: {},
  testResultText: {
    fontSize: theme.fontSize.xs,
    flex: 1,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.sm,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderStyle: 'dashed',
  },
  addButtonText: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: theme.colors.white,
    borderRadius: theme.borderRadius.lg,
    padding: 20,
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.bold,
    marginBottom: 16,
    textAlign: 'center',
  },
  inputLabel: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.textSecondary,
    marginBottom: 4,
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    padding: 10,
    fontSize: theme.fontSize.sm,
    color: theme.colors.text,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: theme.borderRadius.sm,
    alignItems: 'center',
  },
  cancelBtn: {
    backgroundColor: theme.colors.surfaceDark,
  },
  cancelBtnText: {
    color: theme.colors.textSecondary,
    fontWeight: theme.fontWeight.medium,
  },
  saveBtn: {
    backgroundColor: theme.colors.primary,
  },
  saveBtnText: {
    color: theme.colors.white,
    fontWeight: theme.fontWeight.semibold,
  },
});
