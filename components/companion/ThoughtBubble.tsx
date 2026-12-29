import React, { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse } from 'react-native-svg';
import { whaleInk } from './Whale';

export const tipDuration = 6500;
type Placement = 'above' | 'below' | 'beside';
type BubbleProps = { text: string; onLeft: boolean; placement: Placement; still: boolean };

export function ThoughtBubble({ text, onLeft, placement, still }: BubbleProps) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) return;
    const show = (toValue: number, duration: number) => Animated.timing(progress, {
      toValue, duration, easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    const animation = Animated.sequence([
      show(1, 240), Animated.delay(tipDuration - 420), show(0, 180),
    ]);
    animation.start();
    return () => animation.stop();
  }, [progress, still]);

  const beside = placement === 'beside';
  const below = placement === 'below';
  const dotsInset = beside ? -26 : below ? 24 : 18;
  const scale = progress.interpolate({ inputRange: [0, 0.65, 1], outputRange: [0.8, 1.035, 1] });
  const offset = progress.interpolate({ inputRange: [0, 1], outputRange: [below ? -7 : 7, 0] });
  return (
    <Animated.View style={[styles.bubble, !still && {
      opacity: progress, transform: [{ translateY: offset }, { scale }],
    }]}>
      <View style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Ellipse cx="50%" cy="51%" rx="48%" ry="46%" fill="#C9D8FF" stroke="white" strokeWidth={3} />
          <Ellipse cx="50%" cy="48%" rx="48%" ry="45%" fill="#FFFFFF" stroke={whaleInk} strokeWidth={2.4} />
        </Svg>
      </View>
      <View style={[
        styles.dots,
        beside ? { top: '48%' } : below ? { top: -21 } : { bottom: -21 },
        onLeft ? { left: dotsInset } : { right: dotsInset },
        { transform: [{ scaleX: onLeft ? -1 : 1 }, { scaleY: below ? -1 : 1 }] },
      ]}>
        <Svg width={30} height={24}>
          <Circle cx={7} cy={7} r={5.5} stroke={whaleInk} strokeWidth={2.2} fill="#F4FBFF" />
          <Circle cx={22} cy={17} r={3.6} stroke={whaleInk} strokeWidth={2} fill="white" />
        </Svg>
      </View>
      <Text style={styles.message} numberOfLines={2} accessibilityLabel={text.replace('\n', ' ')}>
        {text}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    pointerEvents: 'none', alignItems: 'center', justifyContent: 'center',
    minWidth: 108, minHeight: 56, paddingHorizontal: 21, paddingTop: 13, paddingBottom: 16,
  },
  dots: { position: 'absolute' },
  message: { color: whaleInk, fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
});
