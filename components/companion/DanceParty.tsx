import React, { useEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { Whale } from './Whale';
import type { Preferences } from './companion';

const dancers = [
  require('@/assets/images/pet01.gif'),
  require('@/assets/images/pet02.gif'),
  require('@/assets/images/pet03.gif'),
  require('@/assets/images/pet04.gif'),
];

export const danceHoldMs = 1500;
export const danceDuration = 5400;
type Props = {
  width: number; height: number; origin: { x: number; y: number }; size: number;
  character: Preferences['character']; still: boolean;
};

// One clock for the entire routine. Native runs the transforms without
// sending frame updates through React, even while all four GIFs decode.
export function DanceParty({ width, height, origin, size, character, still }: Props) {
  const [clock] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) return;
    const animation = Animated.timing(clock, {
      toValue: danceDuration, duration: danceDuration, easing: Easing.linear,
      isInteraction: false, useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [clock, still]);

  const span = Math.min(width, 540, height * 2);
  const step = span / 5;
  const floor = Math.min(height - 20, Math.max(height * 0.63, step + 74));
  const tween = (inputRange: number[], outputRange: number[]) =>
    clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const fade = tween([0, 320, 4850, danceDuration], [0, 1, 1, 0]);
  const beats = Array.from({ length: 17 }, (_, i) => 1180 + i * 210);
  const leaderX = origin.x + size / 2 - width / 2;
  const leaderY = origin.y + size / 2 - floor + step / 2;
  const arc = [0, 300, 600, ...beats, 4800, 5100, danceDuration];
  const leader = !still && { transform: [
    { translateX: tween(arc, [leaderX, leaderX * 0.45, 0, ...beats.map((_, i) => Math.sin(i * Math.PI / 2) * 7), 0, leaderX * 0.55, leaderX]) },
    { translateY: tween(arc, [leaderY, Math.min(leaderY, 0) - 34, 0, ...beats.map((_, i) => i % 2 ? -24 : 0), 0, Math.min(leaderY, 0) - 28, leaderY]) },
    { scale: tween([0, 300, 600, 4800, 5100, danceDuration], [size / step, 1.18, 1, 1, 1.15, size / step]) },
  ] };

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="whale-dance">
      <Animated.View style={[styles.stage, { width: span, height: step + 114, top: floor - step - 92, left: (width - span) / 2,
        opacity: still ? 1 : fade }]}>
        <Text style={styles.caption}>✦　小鲸舞团，集合！　✦</Text>
        <View style={styles.floor} />
        {[0, 1, 2, 3, 4].map(i => (
          <View key={i} style={[styles.shadow, { left: step * (i + 0.21), width: step * 0.58 }]} />
        ))}
        {!still && Array.from({ length: 10 }, (_, i) => (
          <Animated.View key={i} style={[styles.spark, {
            left: (i + 0.5) * span / 10, bottom: 38 + (i % 3) * 12,
            backgroundColor: ['#86F3FF', '#FFCA69', '#FF9BCC'][i % 3],
            opacity: tween(beats, beats.map((_, j) => (j + i) % 2 ? 0.9 : 0.15)),
            transform: [{ translateY: tween(beats, beats.map((_, j) => (j + i) % 2 ? -step : -step * 0.55)) }, { rotate: '45deg' }],
          }]} />
        ))}
      </Animated.View>
      {still ? (
        <Image source={require('@/assets/images/pet-lineup.png')} resizeMode="contain"
          style={{ position: 'absolute', width: span, height: span / 4, left: (width - span) / 2, top: floor - span / 4 }} />
      ) : dancers.map((source, i) => {
        const slot = [0, 1, 3, 4][i];
        const side = slot < 2 ? -1 : 1;
        const enter = [680, 360, 520, 840][i];
        const exit = 4650 + (3 - i) * 80;
        const times = [enter, enter + 190, enter + 320, ...beats, exit, exit + 120, exit + 370];
        const bounce = beats.map((_, j) => j % 2 === 0 ? 0 : (j < 12 && (i + Math.floor(j / 2)) % 4 ? -6 : -27));
        return (
          <Animated.View key={i} style={{
            position: 'absolute', width: step, height: step, top: floor - step,
            left: width / 2 + step * (slot - 2.5),
            opacity: tween([enter, enter + 120, exit + 160, exit + 370], [0, 1, 1, 0]),
            transform: [
              { translateY: tween(times, [step, -22, 0, ...bounce, 0, -12, step]) },
              { rotate: clock.interpolate({ inputRange: times, extrapolate: 'clamp',
                outputRange: [-22 * side, 9 * side, 0, ...beats.map((_, j) => 10 * side * Math.sin(j * Math.PI / 2)), 0, 6 * side, 24 * side].map(n => `${Math.round(n)}deg`) }) },
              { scale: tween([enter, enter + 190, enter + 320, exit, exit + 370], [0.35, 1.08, 1, 1, 0.35]) },
            ],
          }}>
            <Image source={source} resizeMode="contain" style={{ width: step, height: step }} />
          </Animated.View>
        );
      })}
      <Animated.View style={[{ position: 'absolute', left: (width - step) / 2, top: floor - step }, leader]}>
        <Whale character={character} expression="happy" still size={step} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', borderRadius: 28, backgroundColor: '#172759F5', overflow: 'hidden', alignItems: 'center' },
  caption: { marginTop: 15, color: '#FFE79B', fontWeight: '700', fontSize: 16, letterSpacing: 1 },
  floor: { position: 'absolute', bottom: -26, height: 66, width: '116%', borderRadius: 180, backgroundColor: '#5865BD', borderColor: '#A8D7FF', borderWidth: 2 },
  shadow: { position: 'absolute', bottom: 18, height: 8, backgroundColor: '#29316B', borderRadius: 50 },
  spark: { position: 'absolute', width: 5, height: 5, borderRadius: 1 },
});
