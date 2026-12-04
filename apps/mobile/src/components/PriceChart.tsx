import { space } from '@flightcheck/design';
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useTheme } from '@/theme/theme';

export interface PricePoint {
  readonly t: number;
  readonly amount: number;
}

/**
 * Step line of valid prices (D1). Gaps longer than `gapMs` break the line instead of
 * interpolating (d.hist.gap); a price with a gap on both sides is drawn as a dot, so it does not vanish.
 * A dashed line marks the target when there is one.
 */
export function PriceChart({ points, target, gapMs, label }: { points: readonly PricePoint[]; target: number | null; gapMs: number; label: string }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const height = 140;
  const pad = 8;
  const amounts = [...points.map((p) => p.amount), ...(target === null ? [] : [target])];
  const lo = Math.min(...amounts);
  const hi = Math.max(...amounts);
  const span = hi - lo || 1;
  const t0 = points[0]?.t ?? 0;
  const t1 = points.at(-1)?.t ?? 1;
  const x = (t: number) => pad + ((t - t0) / (t1 - t0 || 1)) * (width - 2 * pad);
  const y = (a: number) => pad + (1 - (a - lo) / span) * (height - 2 * pad);
  let d = '';
  const alone: PricePoint[] = [];
  points.forEach((p, i) => {
    const prev = points[i - 1];
    const next = points[i + 1];
    const startsRun = !prev || p.t - prev.t > gapMs;
    if (startsRun) d += `M${x(p.t)},${y(p.amount)}`;
    else d += `H${x(p.t)}V${y(p.amount)}`;
    if (startsRun && (!next || next.t - p.t > gapMs)) alone.push(p);
  });
  const low = points.reduce<PricePoint | null>((m, p) => (m === null || p.amount < m.amount ? p : m), null);
  return (
    <View role="img" aria-label={label} style={{ height, marginVertical: space[2] }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {target === null ? null : (
            <Line x1={pad} x2={width - pad} y1={y(target)} y2={y(target)} stroke={c['ink-500']} strokeWidth={1} strokeDasharray="4 4" />
          )}
          <Path d={d} stroke={c['brand-primary']} strokeWidth={2} fill="none" />
          {alone.map((p) => (
            <Circle key={p.t} testID="chart-alone" cx={x(p.t)} cy={y(p.amount)} r={2.5} fill={c['brand-primary']} />
          ))}
          {low ? <Circle cx={x(low.t)} cy={y(low.amount)} r={4} fill={c['brand-primary']} /> : null}
        </Svg>
      ) : null}
    </View>
  );
}
