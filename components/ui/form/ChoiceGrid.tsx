import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '@/components/base/Text';
import theme from '@/theme';

interface Choice {
  key: string | number;
  label: string;
  selected: boolean;
  onPress: () => void;
}

interface Props {
  choices: Choice[];
  columns: 2 | 3 | 4;
  outlined?: boolean;
}

// Form rows explicitly. Percentage widths plus gaps can overflow by a
// fraction of a pixel in Yoga, moving a whole button to the next line.
export function ChoiceGrid({ choices, columns, outlined }: Props) {
  const rows = [];
  let start = 0;
  for (let remaining = Math.ceil(choices.length / columns); remaining > 0; remaining--) {
    // Balance incomplete grids (e.g. seven choices become 3 + 2 + 2).
    const count = Math.ceil((choices.length - start) / remaining);
    rows.push(
      <View key={start} style={styles.row}>
        {choices.slice(start, start + count).map(({ key, label, selected, onPress }) => (
          <TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{ selected }}
            onPress={onPress} style={[styles.button, selected && (outlined ? styles.outlined : styles.active)]}>
            <Text style={[styles.label, selected && (outlined ? styles.outlinedText : styles.activeText)]}>
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    );
    start += count;
  }
  return <View style={styles.grid}>{rows}</View>;
}

const styles = StyleSheet.create({
  grid: { gap: 6 },
  row: { flexDirection: 'row', gap: 6 },
  button: {
    flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center',
    paddingHorizontal: 2, paddingVertical: theme.spacing.sm,
    borderRadius: theme.borderRadius.md, borderWidth: 1, borderColor: 'transparent',
    backgroundColor: '#F0F3F8',
  },
  label: { textAlign: 'center', fontSize: theme.fontSize.sm, color: theme.colors.text },
  active: { backgroundColor: theme.colors.primary },
  activeText: { color: theme.colors.white },
  outlined: { backgroundColor: '#E5F1FF', borderColor: theme.colors.primary },
  outlinedText: { color: theme.colors.primaryDark, fontWeight: '600' },
});
