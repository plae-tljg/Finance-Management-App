import React, { memo, useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '@/components/base/Text';
import { useCategoryService } from '@/services/business/CategoryService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { LoadingView } from '@/components/base/LoadingView';
import type { Category } from '@/services/database/schemas/Category';
import theme from '@/theme';

interface CategoryInputProps {
  type?: Category['type'];
  selectedId: number | null;
  onSelect: (category: { id: number; name: string } | null) => void;
}

export const CategoryInput = memo(function CategoryInput({ selectedId, onSelect, type }: CategoryInputProps) {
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

  const handleSelect = useCallback((category: Category) => {
    onSelect(selectedId === category.id ? null : category);
  }, [selectedId, onSelect]);

  if (isLoading) {
    return <LoadingView message="加载分类..." />;
  }

  return (
    <View>
      <Text style={styles.label}>类别</Text>
      <View style={styles.grid}>
        {categories.map(category => (
          <TouchableOpacity key={category.id} accessibilityRole="button"
            accessibilityState={{ selected: selectedId === category.id }}
            style={[styles.categoryItem, selectedId === category.id && styles.selectedCategory]}
            onPress={() => handleSelect(category)}>
            <Text style={[styles.categoryName, selectedId === category.id && styles.selectedCategoryName]}>
              {category.name}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  label: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: '2%',
  },
  categoryItem: {
    minHeight: 42,
    justifyContent: 'center',
    padding: 6,
    backgroundColor: '#F0F3F8',
    borderRadius: 6,
    width: '32%',
    marginBottom: 6,
  },
  selectedCategory: {
    backgroundColor: theme.colors.primary,
  },
  categoryName: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.text,
    textAlign: 'center',
  },
  selectedCategoryName: {
    color: theme.colors.white,
  },
});
