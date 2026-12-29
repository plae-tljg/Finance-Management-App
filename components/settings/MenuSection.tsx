import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { Text } from '@/components/base/Text';
import { Card } from '@/components/base/Card';
import theme from '@/theme';

export type MenuLink = { title: string; icon: keyof typeof Ionicons.glyphMap; href: Href; note?: string };

export function MenuSection({ title, links }: { title: string; links: MenuLink[] }) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{title}</Text>
      <Card style={styles.card}>
        {links.map(({ title, icon, href, note }, i) => (
          <Pressable key={title} accessibilityRole="button" onPress={() => router.push(href)}
            style={({ pressed }) => [styles.row, i > 0 && styles.border, pressed && styles.pressed]}>
            <Ionicons name={icon} size={21} color={theme.colors.primaryDark} />
            <View style={styles.label}>
              <Text style={styles.title}>{title}</Text>
              {!!note && <Text variant="caption" style={styles.note}>{note}</Text>}
            </View>
            <Ionicons name="chevron-forward" size={17} color={theme.colors.textTertiary} />
          </Pressable>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 14, gap: 6 },
  heading: { fontSize: 14, fontWeight: '600', color: theme.colors.textSecondary, marginLeft: 4 },
  card: { padding: 0, paddingHorizontal: 16, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 12 },
  border: { borderTopColor: theme.colors.borderLight, borderTopWidth: StyleSheet.hairlineWidth },
  pressed: { opacity: 0.55 },
  label: { flex: 1, gap: 2 },
  title: { fontWeight: '500', color: theme.colors.text },
  note: { color: theme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
});
