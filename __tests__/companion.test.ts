import { anchor, companionTip, defaults, isQuiet, readPreferences, snap } from '@/components/companion/companion';

it('restores preferences safely and discards invalid values', () => {
  expect(readPreferences('{oops')).toEqual(defaults);
  expect(readPreferences('null')).toEqual(defaults);
  expect(readPreferences(JSON.stringify({
    speech: false, display: 'mini', frequency: 'often', expression: 'curious',
    personality: 'brief', quietStart: 28, quietEnd: -5, reduceMotion: 'no',
    position: { edge: 'left', heightRatio: 2 },
  }))).toEqual({
    ...defaults, speech: false, display: 'mini', frequency: 'often', expression: 'curious',
    personality: 'brief', position: { edge: 'left', heightRatio: 1 },
  });
});

it('supports disabled, overnight, same-day and all-day quiet hours', () => {
  expect(isQuiet(defaults, 23)).toBe(false);
  const overnight = { ...defaults, quiet: true };
  expect([21, 22, 0, 7, 8].map(hour => isQuiet(overnight, hour))).toEqual([false, true, true, true, false]);
  const daytime = { ...overnight, quietStart: 6 };
  expect([5, 6, 7, 8].map(hour => isQuiet(daytime, hour))).toEqual([false, true, true, false]);
  expect(isQuiet({ ...overnight, quietStart: 8 }, 17)).toBe(true);
});

it('snaps to the closest edge, clamps drags and preserves relative height on resize', () => {
  const area = { left: 8, right: 308, top: 70, bottom: 470 };
  const saved = snap(85, 170, area);
  expect(saved).toEqual({ edge: 'left', heightRatio: 0.25 });
  expect(anchor(saved, { ...area, bottom: 870 })).toEqual({ x: 8, y: 270 });
  expect(anchor(snap(220, -10, area), area)).toEqual({ x: 308, y: 70 });
  expect(anchor(snap(-10, 840, area), area)).toEqual({ x: 8, y: 470 });
  expect(snap(200, 70, { ...area, bottom: 70 }).heightRatio).toBe(0);
});

it('uses local days, omits future records, distinguishes transfer fees and rotates deterministic tips', () => {
  const now = new Date(2026, 0, 6, 12);
  const income = { date: '2026-01-06 10:00:00', type: 'income' } as const;
  const transfer = { date: '2026-01-06', type: 'transfer', fee: 1.5 } as const;
  const rows = [
    income, transfer, { ...income, date: '2026-01-02' },
    { ...income, date: '2025-12-31' }, { ...income, date: '2026-01-06 14:00:00' },
    { ...income, date: 'bad' }, { ...income, date: now.toISOString() },
    { ...income, date: '2026-01-06 00:00:01' },
  ];
  const tip = (turn: number) => companionTip(rows, now, 'brief', turn);
  expect(tip(0)).toEqual({ text: '今日已记 4 笔。', expression: 'happy' });
  expect(tip(1).text).toContain('手续费');
  expect(tip(2).text).toContain('收入');
  expect(tip(3).text).toContain('2 天');
  expect(tip(5)).toEqual(tip(0));
  expect(companionTip([{ ...transfer, fee: 0 }], now, 'gentle', 1).text).toContain('本金');
  expect(companionTip(rows, now, 'playful', 0).text).not.toEqual(tip(0).text);
  expect(companionTip([], now, 'brief', 0).text).toContain('本月暂无记录');
});

it('keeps all personalities to two short lines without exposing payees or amounts', () => {
  const now = new Date(2026, 0, 6, 12);
  const data = { date: '2026-01-06', name: '保密', amount: 3456, type: 'income' } as const;
  const transfer = { ...data, type: 'transfer', fee: 234 } as const;
  const rows = [data, transfer, { ...data, date: '2026-01-01' }];
  for (const personality of ['gentle', 'playful', 'brief'] as const) {
    for (let turn = 0; turn < 5; turn++) {
      const { text } = companionTip(rows, now, personality, turn);
      expect(text).not.toMatch(/保密|3456|234/);
      expect(text.split('\n').length).toBeLessThanOrEqual(2);
      for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(12);
    }
  }
});
