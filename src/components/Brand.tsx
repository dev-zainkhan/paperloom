import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '@/theme';

/** The woven P. Same shape as scripts/build-icons.mjs. */
export function Mark({ height = 30 }: { height?: number }) {
  const { c } = useTheme();
  return (
    <Svg height={height} width={(height * 202) / 296} viewBox="0 0 202 296">
      <Path d="M80 52H110a58 58 0 0 1 0 116H0" fill="none" stroke={c.sun} strokeWidth={68} />
      <Rect width={68} height={122} fill={c.ink} />
      <Rect y={214} width={68} height={82} fill={c.ink} />
    </Svg>
  );
}
