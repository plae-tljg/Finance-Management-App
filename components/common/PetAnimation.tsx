import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, AppState, Keyboard, PanResponder, Platform, Pressable, StyleSheet, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, type Href } from 'expo-router';
import { useFinance } from '@/contexts/FinanceContext';
import { databaseService } from '@/services/database';
import { useTransactionService } from '@/services/business/TransactionService';
import {
  anchor, clamp, companionTip, frequencyMinutes, isQuiet, snap, type Bounds, type Preferences,
} from '@/components/companion/companion';
import { useCompanion } from '@/components/companion/useCompanion';
import { useReducedMotion, Whale } from '@/components/companion/Whale';
import { ThoughtBubble, tipDuration } from '@/components/companion/ThoughtBubble';
import { DanceParty, danceDuration, danceHoldMs } from '@/components/companion/DanceParty';

const web = Platform.OS === 'web';
const dragStyle = web ? ({ touchAction: 'none', cursor: 'pointer' } as const) : undefined;

function useCanFloat() {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [editing, setEditing] = useState(Keyboard.isVisible());
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => sub?.remove();
  }, []);
  useEffect(() => {
    if (web && typeof document !== 'undefined') {
      // React Native Web doesn't emit keyboard events.
      const check = () => setEditing(!!document.activeElement?.matches('input, textarea, [contenteditable="true"]'));
      check();
      document.addEventListener('focusin', check);
      document.addEventListener('focusout', check);
      return () => {
        document.removeEventListener('focusin', check);
        document.removeEventListener('focusout', check);
      };
    }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setEditing(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setEditing(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return active && !editing;
}

function useQuietHours(visible: boolean, prefs: Preferences) {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    if (!visible || !prefs.quiet) return;
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const now = new Date();
      setHour(now.getHours());
      const next = new Date(now);
      next.setHours(now.getHours() + 1, 0, 0, 0);
      timer = setTimeout(check, next.getTime() - now.getTime());
    }
    check();
    return () => clearTimeout(timer);
  }, [visible, prefs.quiet]);
  return isQuiet(prefs, hour);
}

function useTip(enabled: boolean, prefs: Preferences) {
  const { error, isReady } = useFinance();
  const service = useTransactionService(databaseService);
  const last = useRef(0);
  const turn = useRef(0);
  const [tip, setTip] = useState<ReturnType<typeof companionTip> | null>(null);
  const { personality, frequency } = prefs;
  useEffect(() => {
    setTip(null);
    if (!enabled || !isReady || error) return;
    const period = frequencyMinutes[frequency] * 60_000;
    let cancelled = false;
    let hide: ReturnType<typeof setTimeout>;
    async function speak() {
      // FinanceContext only holds three recent rows. Read this month only
      // when a message is due, including after midnight and month changes.
      const now = new Date();
      const entries = await service.getTransactionsByMonth(now.getFullYear(), now.getMonth() + 1)
        .catch(() => null);
      if (cancelled) return;
      if (entries && !isQuiet(prefs, new Date().getHours())) {
        last.current = Date.now();
        setTip(companionTip(entries, now, personality, turn.current++));
        hide = setTimeout(() => setTip(null), tipDuration);
      }
      next = setTimeout(speak, period);
    }
    // A quick detour through Add or chat shouldn't trigger another message.
    let next = setTimeout(speak, Math.max(2500, last.current + period - Date.now()));
    return () => { cancelled = true; clearTimeout(next); clearTimeout(hide); };
  }, [enabled, service, error, isReady, personality, frequency, prefs]);
  return enabled ? tip : null;
}

export function PetAnimation({ visible }: { visible: boolean }) {
  const { prefs, ready } = useCompanion();
  const insets = useSafeAreaInsets();
  const canFloat = useCanFloat();
  const show = visible && ready && canFloat && prefs.display !== 'hidden';
  const quiet = useQuietHours(show, prefs);
  const mini = prefs.display === 'mini';
  const [area, setArea] = useState({ width: 0, height: 0 });
  const size = mini ? 46 : 84;
  const bounds = useMemo(() => ({
    left: 0, top: 0, right: area.width - size, bottom: area.height - size,
  }), [area, size]);
  const canSpeak = show && !mini && !quiet && prefs.speech && bounds.right > 130 && bounds.bottom >= 0;
  const tip = useTip(canSpeak, prefs);

  if (!show) return null;
  return (
    <View
      style={[styles.overlay, {
        top: insets.top + 86, bottom: (web ? insets.bottom : Math.max(60, insets.bottom)) + 10,
        left: insets.left + 8, right: insets.right + 8,
      }]}
      onLayout={({ nativeEvent: { layout } }) => setArea({ width: layout.width, height: layout.height })}
    >
      {bounds.right >= 0 && bounds.bottom >= 0 && (
        <DraggableWhale
          key={`${area.width}:${area.height}:${size}`}
          size={size} bounds={bounds} quiet={quiet} tip={tip}
        />
      )}
    </View>
  );
}

interface DraggableProps {
  size: number;
  bounds: Bounds;
  quiet: boolean;
  tip: ReturnType<typeof companionTip> | null;
}

function DraggableWhale({ size, bounds, quiet, tip }: DraggableProps) {
  const { prefs, update } = useCompanion();
  const still = useReducedMotion(prefs.reduceMotion);
  const [dragging, setDragging] = useState(false);
  const [dancing, setDancing] = useState(false);
  const [holding, setHolding] = useState(false);
  const pressedAt = useRef<number | null>(null);
  const danced = useRef(false);
  const hint = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(hint.current), []);
  useEffect(() => {
    if (!dancing) return;
    const end = setTimeout(() => setDancing(false), danceDuration);
    return () => clearTimeout(end);
  }, [dancing]);
  const dragged = useRef(false);
  const [point] = useState(() => new Animated.ValueXY(anchor(prefs.position, bounds)));
  const onLeft = prefs.position.edge === 'left';
  const pan = useMemo(() => {
    let start = anchor(prefs.position, bounds);
    let initial = { x: 0, y: 0 };
    function move(dx: number, dy: number) {
      return {
        x: clamp(start.x + dx, bounds.left, bounds.right),
        y: clamp(start.y + dy, bounds.top, bounds.bottom),
      };
    }
    function finish(position: Preferences['position']) {
      setDragging(false);
      const toValue = anchor(position, bounds);
      if (still) point.setValue(toValue);
      else Animated.timing(point, { toValue, duration: 195, useNativeDriver: false }).start();
    }
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => {
        if (Math.hypot(g.dx, g.dy) <= 6) return false;
        // PanResponder resets dx/dy on grant. Preserve the movement that
        // crossed the threshold, especially for quick mouse drags.
        initial = { x: g.dx, y: g.dy };
        return true;
      },
      onPanResponderGrant: () => {
        clearTimeout(hint.current);
        setHolding(false);
        setDancing(false);
        dragged.current = true;
        setDragging(true);
        point.stopAnimation(value => {
          start = { x: value.x + initial.x, y: value.y + initial.y };
          point.setValue(move(0, 0));
        });
      },
      onPanResponderMove: (_, g) => point.setValue(move(g.dx, g.dy)),
      onPanResponderRelease: (_, g) => {
        const { x, y } = move(g.dx, g.dy);
        const position = snap(x, y, bounds);
        finish(position);
        update({ position });
      },
      onPanResponderTerminate: () => finish(prefs.position),
    });
  }, [bounds, point, prefs.position, still, update]);

  const expression = holding ? 'curious' : prefs.expression !== 'auto' ? prefs.expression
    : dragging ? 'curious' : quiet ? 'sleepy' : tip?.expression ?? 'smile';
  const origin = anchor(prefs.position, bounds);
  const { y } = origin;
  const placement = y >= 84 ? 'above' : bounds.bottom - y >= 84 ? 'below' : 'beside';
  const inset = placement === 'beside' ? size + 22 : size * 0.6;
  return (
    <>
      {dancing && <DanceParty origin={origin} size={size} width={bounds.right + size} height={bounds.bottom + size}
        character={prefs.character} still={still} />}
      {(tip || holding) && !dragging && !dancing && (
        <View
          style={[
            styles.bubble, { maxWidth: Math.min(202, bounds.right + size - inset) },
            onLeft ? { left: inset } : { right: inset },
            placement === 'above' ? { bottom: bounds.bottom + size - y }
              : { top: placement === 'below' ? y + size : y },
          ]}
        >
          <ThoughtBubble text={holding ? '松开设置，继续按住…' : tip!.text} onLeft={onLeft} placement={placement} still={still} />
        </View>
      )}
      <Animated.View
        {...pan.panHandlers}
        style={[styles.floater, dragStyle, { transform: point.getTranslateTransform() }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="小鲸，打开财务秘书"
          accessibilityHint="拖动可调整位置，按住半秒后松开打开伙伴设置，按住一秒半有惊喜"
          onPointerDown={web ? event => {
            const target = event.currentTarget as unknown as HTMLElement;
            target.setPointerCapture?.(event.nativeEvent.pointerId);
          } : undefined}
          delayLongPress={danceHoldMs}
          onPressIn={() => {
            dragged.current = false;
            danced.current = false;
            pressedAt.current = Date.now();
            clearTimeout(hint.current);
            hint.current = setTimeout(() => setHolding(true), 500);
          }}
          onPressOut={() => {
            clearTimeout(hint.current);
            setHolding(false);
          }}
          onPress={() => {
            if (dragged.current || danced.current || dancing) return;
            const settings = pressedAt.current !== null && Date.now() - pressedAt.current >= 500;
            pressedAt.current = null;
            router.push((settings ? '/settings/companion' : '/assistant') as Href);
          }}
          onLongPress={() => {
            if (dragged.current) return;
            danced.current = true;
            setHolding(false);
            setDancing(true);
          }}
          style={[styles.target, dragStyle, { width: size, height: size }]}
        >
          {!dancing && <Whale character={prefs.character} size={size} expression={expression} still={still || dragging} facingRight={onLeft} />}
        </Pressable>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', zIndex: 10, pointerEvents: 'box-none' },
  floater: { position: 'absolute', left: 0, top: 0 },
  target: { alignItems: 'center', justifyContent: 'center' },
  bubble: { position: 'absolute', pointerEvents: 'none' },
});
