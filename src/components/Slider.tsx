import { useRef, useState } from 'react';
import { PanResponder, Text, View } from 'react-native';
import { createStyles, font } from '@/theme';

/** -1..1 with a rest point at 0. */
export function Slider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const s = useStyles();
  const [width, setWidth] = useState(1);
  const live = useRef({ value, width, onChange });
  live.current = { value, width, onChange };
  const pan = useRef(
    (() => {
      let from = 0;
      const set = (v: number) => {
        const snapped = Math.abs(v) < 0.06 ? 0 : Math.max(-1, Math.min(1, v));
        live.current.onChange(Math.round(snapped * 50) / 50);
      };
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          from = (e.nativeEvent.locationX / live.current.width) * 2 - 1;
          set(from);
        },
        onPanResponderMove: (_, g) => set(from + (g.dx / live.current.width) * 2),
      });
    })(),
  ).current;
  const at = ((value + 1) / 2) * 100;
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: -100, max: 100, now: Math.round(value * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.max(-1, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))}
      style={s.wrap}
    >
      <Text style={s.label}>{label}</Text>
      <View style={s.touch} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...pan.panHandlers}>
        <View pointerEvents="none" style={s.track} />
        <View pointerEvents="none" style={[s.fill, value >= 0 ? { left: '50%', width: `${at - 50}%` } : { left: `${at}%`, width: `${50 - at}%` }]} />
        <View pointerEvents="none" style={[s.knob, { left: `${at}%` }]} />
      </View>
      <Text style={s.value}>{value > 0 ? '+' : ''}{Math.round(value * 100)}</Text>
    </View>
  );
}

const useStyles = createStyles(() => ({
  // Always on the editor's dark background.
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 48 },
  label: { ...font.small, color: '#C9CED8', width: 76 },
  touch: { flex: 1, height: 48, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: '#3A3F4A' },
  fill: { position: 'absolute', height: 4, borderRadius: 2, backgroundColor: '#FFC531' },
  knob: { position: 'absolute', width: 24, height: 24, marginLeft: -12, borderRadius: 12, backgroundColor: '#FFFFFF' },
  value: { ...font.small, color: '#FFFFFF', width: 36, textAlign: 'right' },
}));
