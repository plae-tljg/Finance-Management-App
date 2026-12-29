import React, { useEffect, useId, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs as SvgDefs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg';
import type { Expression, Preferences } from './companion';
import { WhaleGirl } from './WhaleGirl';

// The package's web BaseProps declaration omits SVG definition children.
const Defs = SvgDefs as React.ComponentType<React.PropsWithChildren>;
export const whaleInk = '#243361';
const body = 'M8 73 C8 44 27 24 53 24 C85 24 101 48 101 66 Q109 60 104 43 C88 41 82 29 85 16 Q101 16 108 31 Q114 23 123 25 C124 36 120 43 114 46 C126 82 105 115 59 115 C25 115 8 97 8 73Z';
const star = 'M0 -7 Q1 -1 7 0 Q1 1 0 7 Q-1 1 -7 0 Q-1 -1 0 -7';

export function useReducedMotion(preference: boolean) {
  const [system, setSystem] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => { if (active) setSystem(value); })
      .catch(() => { /* Keep still if the system preference is unavailable. */ });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);
  return system || preference;
}

interface WhaleProps {
  character: Preferences['character'];
  size: number;
  expression: Expression;
  still: boolean;
  facingRight?: boolean;
}

export function Whale({ size, expression, still, facingRight, character }: WhaleProps) {
  const id = `sea${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [tide] = useState(() => new Animated.Value(0));
  const [blink, setBlink] = useState(false);
  const sleepy = expression === 'sleepy';
  const happy = expression === 'happy';
  const curious = expression === 'curious';

  useEffect(() => {
    if (still) return;
    const move = (toValue: number) => Animated.timing(tide, {
      toValue, duration: sleepy ? 2550 : 1650, easing: Easing.inOut(Easing.sin),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    const swim = Animated.loop(Animated.sequence([move(1), move(0)]));
    swim.start();
    return () => {
      swim.stop();
      tide.setValue(0);
    };
  }, [still, tide, sleepy]);

  useEffect(() => {
    if (still || sleepy || happy) return;
    let open: ReturnType<typeof setTimeout>;
    const close = setInterval(() => {
      setBlink(true);
      open = setTimeout(() => setBlink(false), 135);
    }, 4350);
    return () => {
      clearInterval(close);
      clearTimeout(open);
      setBlink(false);
    };
  }, [still, sleepy, happy]);

  const lift = tide.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.052] });
  const roll = tide.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '4deg'] });
  return (
    <View style={{ pointerEvents: 'none', width: size, height: size, transform: [{ scaleX: facingRight ? -1 : 1 }] }}>
      <Animated.View style={still ? undefined : { transform: [{ translateY: lift }, { rotate: roll }] }}>
        {character === 'waitress' ? (
          <WhaleGirl size={size} id={id} expression={expression} blink={blink} />
        ) : <BlueWhale {...{ size, id, sleepy, happy, curious, blink, still, lift }} />}
      </Animated.View>
    </View>
  );
}

function BlueWhale({ size, id, sleepy, happy, curious, blink, still, lift }: {
  size: number; id: string; lift: Animated.AnimatedInterpolation<number>;
  sleepy: boolean; happy: boolean; curious: boolean; blink: boolean; still: boolean;
}) {
  return (
    <>
        <Svg width={size} height={size} viewBox="0 0 128 128">
          <Defs>
            <LinearGradient id={id} x1="26%" y1="0%" x2="60%" y2="100%">
              <Stop offset="0" stopColor="#99CFFF" />
              <Stop offset="0.44" stopColor="#7998E9" />
              <Stop offset="1" stopColor="#4959AB" />
            </LinearGradient>
            <LinearGradient id={`${id}Eye`} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0.18" stopColor="#243361" />
              <Stop offset="0.7" stopColor="#586DC7" />
              <Stop offset="1" stopColor="#81DCFD" />
            </LinearGradient>
          </Defs>
          <G strokeLinejoin="round" strokeLinecap="round">
            <Path d={body} fill="none" stroke="white" strokeWidth={9} />
            <Path d={body} fill={`url(#${id})`} />
            <Path d="M96 91 Q115 78 114 52 Q114 70 101 75 Q98 88 83 98Z" fill="#474C98" opacity={0.65} />
            <Path d="M91 24 Q94 34 104 36 M113 37 L119 31" stroke="#CEECFF" strokeWidth={3} fill="none" />
            <Path d="M8 75 C10 55 29 43 48 55 C67 42 88 51 93 72 C99 98 80 114 54 115 Q10 113 8 75Z" fill="#FFFCF5" />
            <Path d="M10 78 Q18 96 47 97 Q83 98 94 78 C94 100 78 115 54 115 Q12 112 10 78" fill="#DEE9FF" />
            <Path d={body} fill="none" stroke={whaleInk} strokeWidth={4} />
            <Path d="M23 46 Q28 38 39 36 M47 34 L49 34" stroke="#DDF8FF" strokeWidth={5} fill="none" />
            <Path d={star} transform="translate(77 43)" fill="#FFF4AD" />
            <Circle cx={86} cy={50} r={2.4} fill="#C9F5FF" />
            {[28, 69].map((x, index) => (
              <G key={x} transform={`translate(${x} 71)`}>
                <Ellipse cx={index ? 9 : -9} cy={13} rx={8} ry={4.6} fill="#FFBABB" />
                <Path d={index ? 'M7 12 L6 15 M12 12 L11 15' : 'M-7 12 L-8 15 M-12 12 L-13 15'} stroke="#F58297" strokeWidth={1.8} />
                {sleepy || blink || happy ? (
                  <Path d={happy ? 'M-8 2 Q0 -11 8 2' : 'M-8 0 Q0 7 8 0'} stroke={whaleInk} strokeWidth={4.5} fill="none" />
                ) : (
                  <G transform={`scale(${curious ? 1.1 : 1})`}>
                    <Ellipse rx={9.6} ry={11.5} fill={`url(#${id}Eye)`} stroke={whaleInk} strokeWidth={2.6} />
                    <Path d={index ? 'M-9 -6 Q-1 -14 12 -7' : 'M-12 -7 Q-1 -14 9 -6'} stroke={whaleInk} strokeWidth={4.6} fill="none" />
                    <Ellipse cx={-3} cy={-4} rx={4.1} ry={3.6} fill="#FFFFFF" />
                    <Circle cx={4.5} cy={2} r={1.7} fill="#FFFFFF" />
                    <Path d="M-4 7 Q0 4 4 7 Q0 11 -4 7" fill="#BBF7FF" />
                  </G>
                )}
              </G>
            ))}
            {curious ? <Ellipse cx={48} cy={82} rx={3.5} ry={4.5} fill={whaleInk} /> : (
              <Path d={happy ? 'M41 78 Q48 80 56 78 C55 91 43 91 41 78Z' : 'M43 80 Q48 86 54 80'} stroke={whaleInk} strokeWidth={3.4} fill={happy ? '#FF91A0' : 'none'} />
            )}
            {/* A pair of flippers holding a lucky coin. */}
            <Circle cx={49} cy={105} r={15} fill="white" />
            <Circle cx={49} cy={104} r={13} stroke={whaleInk} strokeWidth={3.5} fill="#FFB64B" />
            <Circle cx={48} cy={102} r={10} fill="#FFE486" />
            <Path d={star} transform="translate(49 104)" fill="#FFFDF0" stroke="#EA9133" strokeWidth={1.7} />
            <Path d="M13 94 C25 88 43 96 40 106 C38 115 17 111 13 94Z M88 92 C76 89 54 96 58 106 C63 116 85 109 88 92Z" fill="#7295E5" stroke={whaleInk} strokeWidth={3.5} />
            <Path d="M19 96 Q28 95 33 100 M66 100 Q72 95 80 95" stroke="#B8EBFF" strokeWidth={3} fill="none" />
          </G>
        </Svg>
        {!sleepy && (
          <Animated.View style={[StyleSheet.absoluteFill, !still && { transform: [{ translateY: lift }] }]}>
            <Svg width={size} height={size} viewBox="0 0 128 128">
              <Path d="M45 24 Q39 11 32 14 C25 18 31 25 45 24 M50 22 C49 11 55 5 61 9 Q68 17 50 22Z" fill="#8BE5FF" stroke={whaleInk} strokeWidth={3} strokeLinejoin="round" />
              <Circle cx={43} cy={8} r={3.6} fill="#D6F9FF" stroke={whaleInk} strokeWidth={2.6} />
            </Svg>
          </Animated.View>
        )}
    </>
  );
}
