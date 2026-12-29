import React from 'react';
import { Platform } from 'react-native';
import { PageTemplate } from '@/components/base/PageTemplate';
import { DatabaseExport } from '@/components/settings/DatabaseExport';
import { DatabaseDebug } from '@/components/settings/DatabaseDebug';
import { MenuSection, type MenuLink } from '@/components/settings/MenuSection';

export default function SettingsScreen() {
  const native = Platform.OS !== 'web';
  const connections: MenuLink[] = [];
  if (Platform.OS === 'android') connections.push({
    title: 'Web 模式', icon: 'globe-outline', href: '/settings/web-mode',
    note: '在可信局域网中用浏览器访问手机账本',
  });
  connections.push({
    title: 'AI 服务', icon: 'sparkles-outline', href: '/settings/ai-config',
    note: '配置财务秘书和截图识别模型',
  });
  const advanced: MenuLink[] = [{
    title: 'SQL 终端', icon: 'terminal-outline', href: '/debug/sql-terminal',
    note: '手动查询或修改本机账本，写入前需确认',
  }];
  if (__DEV__) advanced.push({ title: '调试日志', icon: 'document-text-outline', href: '/debug/log-viewer' });
  return (
    <PageTemplate title="设置">
      <MenuSection title="连接与服务" links={connections} />
      {native && <DatabaseExport />}
      {native && <MenuSection title="高级工具" links={advanced} />}
      {native && __DEV__ && <DatabaseDebug />}
    </PageTemplate>
  );
}
