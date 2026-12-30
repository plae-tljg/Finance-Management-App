import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { act, create } from 'react-test-renderer';
import { ChoiceGrid } from '@/components/ui/form/ChoiceGrid';

// At 1080 px / 2.625 density minus 56 dp of padding, Yoga wraps the third
// 32% button even with exactly two 2% gaps. Keep row membership independent
// of measured screen width; labels can grow vertically inside their cells.
it.each([
  [3, 0, []],
  [3, 1, [1]],
  [3, 5, [3, 2]],
  [3, 6, [3, 3]],
  [3, 7, [3, 2, 2]],
  [4, 4, [4]],
  [4, 9, [3, 3, 3]],
  [2, 3, [2, 1]],
] as [2 | 3 | 4, number, number[]][])('arranges up to %i columns for %i choices', (columns, count, expected) => {
  const choices = Array.from({ length: count }, (_, key) => ({
    key, label: `自定义类别名称 ${key}`, selected: key === 0, onPress: jest.fn(),
  }));
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<ChoiceGrid choices={choices} columns={columns} />); });
  const buttons = tree.root.findAllByType(TouchableOpacity);
  const rows = [...new Set(buttons.map(button => button.parent!))];
  expect(rows.map(row => row.findAllByType(TouchableOpacity).length)).toEqual(expected);
  for (const row of rows) {
    const style = StyleSheet.flatten(row.props.style);
    expect(style.flexDirection).toBe('row');
    expect(style.flexWrap ?? 'nowrap').toBe('nowrap');
  }
  buttons.forEach((button, index) => {
    const style = StyleSheet.flatten(button.props.style);
    expect(style.flex).toBe(1);
    expect(style.width).toBeUndefined();
    expect(style.height).toBeUndefined();
    expect(button.props.onPress).toBe(choices[index].onPress);
  });
  act(() => tree.unmount());
});
