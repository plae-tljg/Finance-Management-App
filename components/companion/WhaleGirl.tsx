import React from 'react';
import Svg, { Circle, Defs as SvgDefs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg';
import type { Expression } from './companion';

const Defs = SvgDefs as React.ComponentType<React.PropsWithChildren>;
const ink = '#212D54';
const lace = 'M23 64 Q18 55 27 51 Q24 40 36 37 Q36 26 49 26 Q53 15 65 19 Q73 10 83 17 Q95 11 102 21 Q115 19 118 30 Q130 30 132 44 Q143 47 138 61 L119 77 L35 78Z';
const hair = 'M29 79 C22 49 52 28 79 28 C120 28 138 53 133 91 Q132 101 141 118 Q149 132 137 142 L137 133 Q112 162 65 154 Q30 151 21 128 L19 137 C8 116 29 108 29 79Z';

// All features share the same coordinate system, so expressions work down to mini size.
export function WhaleGirl({ size, id, expression, blink }: {
  size: number; id: string; expression: Expression; blink: boolean;
}) {
  const curious = expression === 'curious';
  const happy = expression === 'happy';
  const closed = blink || expression === 'sleepy' || happy;
  return (
    <Svg width={size} height={size} viewBox="0 0 160 160">
      <Defs>
        <LinearGradient id={`${id}Hair`} x1="25%" y1="0%" x2="45%" y2="100%">
          <Stop offset="0" stopColor="#576FB5" />
          <Stop offset="0.52" stopColor="#405998" />
          <Stop offset="1" stopColor="#89B5EB" />
        </LinearGradient>
        <LinearGradient id={`${id}Iris`} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor="#202C55" />
          <Stop offset="0.5" stopColor="#455E9A" />
          <Stop offset="1" stopColor="#98CDF8" />
        </LinearGradient>
      </Defs>
      <G stroke={ink} strokeWidth={2.8} strokeLinejoin="round" strokeLinecap="round">
        {/* Long wavy hair, navy uniform and ruffled apron */}
        <Path d={hair} fill="none" stroke="#FFF" strokeWidth={7} />
        <Path d={hair} fill={`url(#${id}Hair)`} />
        <Path d="M34 97 Q34 112 25 120 Q36 116 39 109 Q32 130 42 140 C40 129 52 125 55 105 M118 94 Q116 114 138 124 L126 120 Q134 135 119 142 Q127 122 108 113" fill="#354B87" stroke="none" />
        <Path d="M41 146 Q46 120 72 116 Q104 113 119 146 Q80 164 41 146Z" fill="#263353" />
        <Path d="M49 149 Q42 141 50 137 Q45 128 56 126 Q54 119 69 116 L94 116 Q105 116 104 126 Q115 127 110 137 Q119 143 110 150 Q80 160 49 149Z" fill="white" />
        <Path d="M56 150 L65 130 L70 143 L89 143 L96 130 L103 151" fill="#D5DFF4" stroke="none" />
        <Path d="M78 132 Q49 114 60 140 Q65 147 78 138 Q91 150 100 141 Q106 117 78 132Z" fill="#374776" />
        <Circle cx={79} cy={135} r={7.6} fill="#FFC669" />
        <Path d="M79 129 L83 135 L79 141 L75 135Z" fill="#FFFADE" stroke="none" />
        <G transform={`rotate(${curious ? -9 : 6} 80 82)`}>
          {/* Curl and pleated headband */}
          <Path d="M82 22 C78 6 60 4 45 20 Q69 6 79 26Z" fill="#5977BD" />
          <Path d={lace} fill="none" stroke="white" strokeWidth={6} />
          <Path d={lace} fill="#FFFEFF" />
          <Path d="M27 51 L38 54 M36 37 L45 44 M49 26 L55 37 M65 19 L68 33 M83 17 L82 29 M102 21 L98 35 M118 30 L110 41 M132 44 L120 50" fill="none" stroke="#BBC8E2" strokeWidth={3} />
          {/* Rounded fins with light undersides */}
          <Path d="M37 71 Q19 90 6 94 Q14 108 40 99 M123 72 Q139 89 154 91 Q150 106 122 100" fill="#516BAB" />
          <Path d="M10 95 Q23 99 33 91 L32 98 Q17 104 10 95 M151 93 Q135 99 125 92 L126 99 Q141 104 151 93" fill="#E8F1FF" stroke="none" />
          <Path d="M32 79 Q32 37 79 39 Q129 35 127 85 C127 118 112 125 76 125 C45 125 29 115 32 79Z" fill="#FFEBE3" />
          <Path d="M38 76 Q61 85 113 78 L123 100 L127 71 L41 58Z" fill="#F5CFCB" stroke="none" />
          <Path d="M67 33 C82 23 111 32 124 49 Q140 66 132 95 Q129 118 109 123 L115 115 L105 117 Q120 107 114 82 Q100 77 94 58 L96 78 L60 78 Q57 69 61 57 Q56 69 46 79 Q35 104 50 116 Q22 110 28 76 L19 84 Q20 67 32 58 Q45 36 67 33Z" fill={`url(#${id}Hair)`} />
          <Path d="M65 34 Q47 43 43 58 M83 39 Q79 48 80 59 M111 47 Q120 54 121 63" stroke="#3D548D" strokeWidth={2} fill="none" />
          <Path d="M37 61 Q41 50 46 51 L44 57 L50 57 Q42 66 37 61 M62 51 Q64 42 70 46 Q74 50 81 43 Q86 44 83 51 Q75 49 70 54 Q63 57 62 51 M108 60 Q117 62 119 55 Q126 66 120 71 Q113 70 108 60" fill="#94B8E8" stroke="none" />
          <Path d="M130 75 Q119 62 119 77 Q120 87 130 81 Q142 89 142 75 Q141 65 130 75Z" fill="#65BBE4" strokeWidth={2} />
          <Circle cx={130} cy={78} r={3.4} fill="#DCF7FF" strokeWidth={1.7} />
          {[55, 96].map((x, i) => (
            <G key={x} transform={`translate(${x} 92)`}>
              <Ellipse cx={i ? 9 : -9} cy={13} rx={7} ry={4} fill="#FFBBB9" stroke="none" />
              <Path d={i ? 'M9 11 L7 14 M13 11 L11 14' : 'M-7 11 L-9 14 M-11 11 L-13 14'} stroke="#E79497" strokeWidth={1.6} />
              {closed ? (
                <Path d={happy ? 'M-10 2 Q-1 -11 10 2' : 'M-10 1 Q0 9 10 1'} fill="none" strokeWidth={4} />
              ) : (
                <G transform={curious ? 'scale(1.05 1.16)' : undefined}>
                  <Path d="M-10 -8 Q0 -12 10 -8 C15 20 -15 20 -10 -8Z" fill={`url(#${id}Iris)`} strokeWidth={2} />
                  <Ellipse cx={-4} cy={-4} rx={4.8} ry={4} fill="white" stroke="none" />
                  <Ellipse cx={2} cy={7} rx={4.9} ry={2.8} fill="#D7F4FF" stroke="none" />
                  <Path d={i ? 'M-11 -10 Q2 -11 13 -7' : 'M-13 -7 Q-5 -10 11 -10'} strokeWidth={4.6} fill="none" />
                </G>
              )}
            </G>
          ))}
          {curious ? <Ellipse cx={75} cy={109} rx={2.6} ry={3.4} fill="#CD7281" strokeWidth={1.5} /> :
            <Path d={happy ? 'M69 106 Q75 108 81 106 Q76 121 69 106Z' : 'M72 108 Q75 111 78 108'} fill={happy ? '#FD9AAB' : 'none'} strokeWidth={2} />}
        </G>
      </G>
    </Svg>
  );
}
