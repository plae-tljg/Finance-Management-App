import React, { memo, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { ChoiceGrid } from './ChoiceGrid';
import { Text } from '@/components/base/Text';
import { useCategoryService } from '@/services/business/CategoryService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { LoadingView } from '@/components/base/LoadingView';
import type { Category } from '@/services/database/schemas/Category';
import theme from '@/theme';

interface CategoryInputProps {
  type?: Category['type'];
  accessory?: React.ReactNode;
  selectedId: number | null;
  onSelect: (category: { id: number; name: string } | null) => void;
}

export const CategoryInput = memo(function CategoryInput({ selectedId, onSelect, type, accessory }: CategoryInputProps) {
  const { isReady, databaseService } = useDatabaseSetup();
  const categoryService = useCategoryService(databaseService);
  const [all, setCategories] = useState<Category[]>([]);
  const categories = type ? all.filter(c => c.type === type) : all;
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const loadCategories = async () => {
      if (!databaseService || !isReady) return;
      // Picker hides retired categories — getActiveCategories filters
      // isActive = 1. The "categories management" page uses findAll()
      // directly so it can see (and re-activate) retired rows.
      const data = await categoryService.getActiveCategories();
      setCategories(data);
      setIsLoading(false);
    };
    loadCategories();
  }, [databaseService, isReady, categoryService]);

  if (isLoading) {
    return <LoadingView message="加载分类..." />;
  }

  return (
    <View>
      <View style={styles.header}>
        <Text style={styles.label}>类别</Text>
        {accessory}
      </View>
      <ChoiceGrid columns={3} choices={categories.map(category => ({
        key: category.id, label: category.name, selected: selectedId === category.id,
        onPress: () => onSelect(selectedId === category.id ? null : category),
      }))} />
    </View>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  label: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.textSecondary,
  },
});
