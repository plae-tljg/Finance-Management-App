import React from 'react';
import { Platform } from 'react-native';
import type { Href } from 'expo-router';
import { PageTemplate } from '@/components/base/PageTemplate';
import { MenuSection } from '@/components/settings/MenuSection';

export default function OptionsPage() {
  return (
    <PageTemplate title="选项" showBack={false}>
      <MenuSection title="记账工具" links={[
        { title: '财务秘书', icon: 'chatbubbles-outline', href: '/assistant' as Href, note: '查询收支、分析消费、起草交易' },
        { title: '记账偏好', icon: 'options-outline', href: '/settings/preferences' as Href, note: '默认账户、支付方式、商户规则与提醒' },
        { title: '鲸鱼伙伴', icon: 'fish-outline', href: '/settings/companion' as Href },
      ]} />
      <MenuSection title="账本管理" links={[
        { title: '账户管理', icon: 'wallet-outline', href: '/accounts' },
        { title: '分类管理', icon: 'pricetag-outline', href: '/categories' },
        { title: '预算默认设置', icon: 'calculator-outline', href: '/budget/defaults' },
        { title: '目标管理', icon: 'flag-outline', href: '/goals' },
      ]} />
      <MenuSection title="应用" links={[
        { title: '设置', icon: 'settings-outline', href: '/settings',
          note: Platform.OS === 'web' ? 'AI 服务' : 'Web 模式、AI 服务、备份与 SQL 终端' },
      ]} />
    </PageTemplate>
  );
}
