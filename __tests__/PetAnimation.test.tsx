import React from 'react';
import { AccessibilityInfo, Animated, DeviceEventEmitter, Platform, Pressable, Switch, Text, View } from 'react-native';
import { act, create } from 'react-test-renderer';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PetAnimation } from '@/components/common/PetAnimation';
import CompanionSettings from '@/app/settings/companion';
import { Whale } from '@/components/companion/Whale';
import { WhaleGirl } from '@/components/companion/WhaleGirl';
import { danceDuration, danceHoldMs } from '@/components/companion/DanceParty';
import { ThoughtBubble } from '@/components/companion/ThoughtBubble';
import { defaults } from '@/components/companion/companion';
import { useCompanion } from '@/components/companion/useCompanion';

const mockService = { getTransactionsByMonth: jest.fn() };
jest.mock('@/contexts/FinanceContext', () => ({ useFinance: () => ({ isReady: true }) }));
jest.mock('@/services/business/TransactionService', () => ({ useTransactionService: () => mockService }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/components/base/PageTemplate', () => ({
  PageTemplate: ({ children }: { children: React.ReactNode }) => children,
}));

const now = new Date(2026, 1, 4, 10);
let tree: ReturnType<typeof create>;
const tick = async (ms: number) => {
  await act(async () => { jest.advanceTimersByTime(ms); });
};
const layout = () => {
  const overlay = tree.root.findAllByType(View).find(node => node.props.onLayout)!;
  act(() => overlay.props.onLayout({ nativeEvent: { layout: { width: 350, height: 500 } } }));
};
const messages = () => tree.root.findAllByType(Text).map(node => node.props.children);

function ResetPreferences() {
  const { update } = useCompanion();
  React.useEffect(() => update(defaults), [update]);
  return null;
}

beforeEach(async () => {
  jest.useFakeTimers().setSystemTime(now);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  mockService.getTransactionsByMonth.mockResolvedValue(Array.from({ length: 7 }, () => ({
    date: '2026-02-04', type: 'expense', amount: 100, accountId: null, categoryId: null, budgetId: null,
  })));
  await act(async () => { tree = create(<PetAnimation visible />); });
  layout();
});
afterEach(async () => {
  await act(async () => { tree.update(<ResetPreferences />); });
  act(() => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it('saves a drag across the screen without opening chat on release', async () => {
  const handlers = tree.root.findAllByType(Animated.View).find(node => node.props.onResponderGrant)!.props;
  const event = {
    nativeEvent: { touches: [{}] },
    touchHistory: {
      mostRecentTimeStamp: 2, numberActiveTouches: 1, indexOfSingleActiveTouch: 0,
      touchBank: [{
        touchActive: true, currentTimeStamp: 2,
        previousPageX: 290, currentPageX: 32, previousPageY: 410, currentPageY: 10,
      }],
    },
  };
  act(() => {
    handlers.onStartShouldSetResponderCapture(event);
    expect(handlers.onMoveShouldSetResponderCapture(event)).toBe(true);
    handlers.onResponderGrant(event);
  });
  expect(tree.root.findByType(Whale).props.expression).toBe('curious');
  await act(async () => { handlers.onResponderRelease(event); });
  act(() => tree.root.findByType(Pressable).props.onPress());
  expect(router.push).not.toHaveBeenCalled();
  expect(tree.root.findByType(Whale).props.facingRight).toBe(true);
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('@finance/companion/v1',
    JSON.stringify({ ...defaults, position: { edge: 'left', heightRatio: 0 } }));
  await tick(2500);
  expect(tree.root.findByType(ThoughtBubble).props).toMatchObject({ placement: 'below', onLeft: true });
});

it('moves the bubble beside the whale on short screens and respects reduced motion', async () => {
  const overlay = tree.root.findAllByType(View).find(node => node.props.onLayout)!;
  act(() => overlay.props.onLayout({ nativeEvent: { layout: { width: 330, height: 130 } } }));
  await tick(2500);
  expect(tree.root.findByType(ThoughtBubble).props).toMatchObject({ placement: 'beside', still: true });
  expect(tree.root.findByType(Text).props.accessibilityLabel).toBe('今天记了 7 笔 送你一颗星！');
});

it('opens chat on tap and settings on release after a shorter hold', async () => {
  const target = tree.root.findByType(Pressable);
  act(() => target.props.onPress());
  expect(router.push).toHaveBeenCalledWith('/assistant');
  act(() => target.props.onPressIn());
  await tick(580);
  expect(router.push).toHaveBeenCalledTimes(1);
  act(() => { target.props.onPressOut(); target.props.onPress(); });
  expect(router.push).toHaveBeenLastCalledWith('/settings/companion');
  act(() => tree.update(<PetAnimation visible={false} />));
  expect(tree.toJSON()).toBeNull();
});

it('summons the dance while the finger stays down and never navigates on release', async () => {
  const target = tree.root.findByType(Pressable);
  expect(target.props.delayLongPress).toBe(danceHoldMs);
  act(() => target.props.onPressIn());
  await tick(danceHoldMs);
  act(() => target.props.onLongPress());
  expect(tree.root.findByProps({ testID: 'whale-dance' })).toBeDefined();
  act(() => { target.props.onPressOut(); target.props.onPress(); });
  expect(router.push).not.toHaveBeenCalled();
  await tick(danceDuration);
  expect(tree.root.findAllByProps({ testID: 'whale-dance' })).toHaveLength(0);
  act(() => { target.props.onPressIn(); target.props.onPressOut(); target.props.onPress(); });
  expect(router.push).toHaveBeenCalledWith('/assistant');
});

it('reads the full month only when due and retains the cooldown through navigation', async () => {
  await tick(2500);
  expect(mockService.getTransactionsByMonth).toHaveBeenCalledWith(2026, 2);
  expect(messages()).toContain('今天记了 7 笔\n送你一颗星！');
  expect(tree.root.findByType(ThoughtBubble).props).toMatchObject({ placement: 'above', onLeft: false });
  await tick(6500);
  expect(messages()).toHaveLength(0);
  act(() => tree.update(<PetAnimation visible={false} />));
  act(() => tree.update(<PetAnimation visible />));
  await tick(5000);
  expect(mockService.getTransactionsByMonth).toHaveBeenCalledTimes(1);
  await tick(15 * 60_000);
  expect(mockService.getTransactionsByMonth).toHaveBeenCalledTimes(2);
});

it('drops a pending message when hidden and skips unavailable monthly data', async () => {
  let resolve!: (value: unknown[]) => void;
  mockService.getTransactionsByMonth.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await tick(2500);
  act(() => tree.update(<PetAnimation visible={false} />));
  await act(async () => resolve([]));
  act(() => tree.update(<PetAnimation visible />));
  mockService.getTransactionsByMonth.mockRejectedValueOnce(new Error('offline'));
  await tick(2500);
  expect(messages()).toHaveLength(0);
});

it('hides for the keyboard and suppresses tips until dismissal', async () => {
  const input = Platform.OS === 'web' ? document.body.appendChild(document.createElement('textarea')) : null;
  act(() => {
    if (input) input.focus();
    else DeviceEventEmitter.emit(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', {});
  });
  expect(tree.toJSON()).toBeNull();
  await tick(3000);
  expect(mockService.getTransactionsByMonth).not.toHaveBeenCalled();
  act(() => {
    if (input) { input.blur(); input.remove(); }
    else DeviceEventEmitter.emit('keyboardDidHide', {});
  });
  expect(tree.root.findByType(Whale)).toBeDefined();
});

it('shares persisted controls between settings and the overlay, including quiet and mini modes', async () => {
  const showSettings = () => act(() => tree.update(<CompanionSettings />));
  const choose = async (label: string) => {
    const button = tree.root.findAllByType(Pressable).find(p => p.props.accessibilityLabel === label)!;
    await act(async () => { button.props.onPress(); });
  };
  const toggle = async (label: string, value: boolean) => {
    const control = tree.root.findAllByType(Switch).find(p => p.props.accessibilityLabel === label)!;
    await act(async () => { control.props.onValueChange(value); });
  };
  const showWhale = () => {
    act(() => tree.update(<PetAnimation visible />));
    layout();
  };
  showSettings();
  expect(tree.root.findByType(WhaleGirl)).toBeDefined();
  await choose('伙伴形象：小蓝鲸');
  showWhale();
  expect(tree.root.findAllByType(WhaleGirl)).toHaveLength(0);
  showSettings();
  await choose('伙伴形象：鲸娘 · 服务生');
  await toggle('免打扰时段', true);
  await choose('结束时间推迟一小时');
  await choose('结束时间推迟一小时');
  await choose('结束时间推迟一小时');
  showWhale();
  expect(tree.root.findByType(WhaleGirl).props.expression).toBe('sleepy');
  expect(tree.root.findByType(Whale).props.expression).toBe('sleepy');
  await tick(3000);
  expect(mockService.getTransactionsByMonth).not.toHaveBeenCalled();
  showSettings();
  await toggle('免打扰时段', false);
  await choose('显示方式：迷你');
  await choose('表情：好奇');
  showWhale();
  expect(tree.root.findByType(Whale).props).toMatchObject({ expression: 'curious', size: 46 });
  await tick(3000);
  expect(mockService.getTransactionsByMonth).not.toHaveBeenCalled();
  showSettings();
  await choose('显示方式：正常');
  await toggle('显示消息气泡', false);
  showWhale();
  await tick(3000);
  expect(mockService.getTransactionsByMonth).not.toHaveBeenCalled();
  showSettings();
  await choose('显示方式：隐藏');
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@finance/companion/v1',
    JSON.stringify({ ...defaults, display: 'hidden', expression: 'curious', speech: false, quietEnd: 11 }));
  act(() => tree.update(<PetAnimation visible />));
  expect(tree.toJSON()).toBeNull();
});
