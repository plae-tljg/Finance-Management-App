import { Tabs, usePathname } from 'expo-router';
import React from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HapticTab } from '@/components/common/ui/HapticTab';
import { PetAnimation } from '@/components/common/PetAnimation';
import { useCompanion } from '@/components/companion/useCompanion';
import { useReducedMotion } from '@/components/companion/Whale';
import theme from '@/theme';

const IS_WEB = Platform.OS === 'web';

export default function TabLayout() {
  const pathname = usePathname().split('#')[0];
  const { prefs } = useCompanion();
  const still = useReducedMotion(prefs.reduceMotion);

  // Opt in only on browsing screens, keeping new forms and stacked routes clear.
  const showPet = pathname === '/' || pathname === '/details';

  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          animation: IS_WEB || still ? 'none' : 'fade',
          tabBarHideOnKeyboard: true,
          // On web the WebShell renders a top nav; hide the bottom tab
          // bar so the page doesn't end up with two competing navs.
          tabBarStyle: IS_WEB
            ? { display: 'none', height: 0, borderTopWidth: 0 }
            : {
                backgroundColor: theme.colors.surface,
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                elevation: 0,
                height: 60,
                paddingBottom: 8,
                paddingTop: 8,
              },
          tabBarActiveTintColor: theme.colors.primary,
          tabBarInactiveTintColor: theme.colors.textSecondary,
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '500',
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: '首页',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="home" size={size} color={color} />
            ),
            tabBarButton: (props) => <HapticTab {...props} />,
          }}
        />
        <Tabs.Screen
          name="details"
          options={{
            title: '详情',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="list" size={size} color={color} />
            ),
            tabBarButton: (props) => <HapticTab {...props} />,
          }}
        />
        <Tabs.Screen
          name="add"
          options={{
            title: '添加',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="add-circle" size={size} color={color} />
            ),
            tabBarButton: (props) => <HapticTab {...props} />,
          }}
        />
        <Tabs.Screen
          name="options"
          options={{
            title: '选项',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="menu" size={size} color={color} />
            ),
            tabBarButton: (props) => <HapticTab {...props} />,
          }}
        />
      </Tabs>
      <PetAnimation visible={showPet} />
    </>
  );
}
