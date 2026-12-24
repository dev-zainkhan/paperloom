import { useMemo, useRef, useState } from 'react';
import { PanResponder, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Point, Quad } from '@/types';

const PAD = 26;
const LOUPE = 118;
const LOUPE_ZOOM = 2.4;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

interface Props {
  uri: string;
  /** Height divided by width of the photo. */
  ratio: number;
  quad: Quad;
  onChange: (quad: Quad) => void;
}

/**
 * Drag a corner, or the middle of an edge to move that whole edge. A magnifier shows
 * what's under your finger, so corners can be placed exactly.
 */
export function CropView({ uri, ratio, quad, onChange }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [held, setHeld] = useState<Point | null>(null);

  const frame = useMemo(() => {
    const w = Math.max(1, Math.min(box.w - PAD * 2, (box.h - PAD * 2) / ratio));
    return { w, h: w * ratio, x: (box.w - w) / 2, y: (box.h - w * ratio) / 2 };
  }, [box, ratio]);

  const latest = useRef({ quad, frame, onChange });
  latest.current = { quad, frame, onChange };

  const responder = useRef(
    (() => {
      let handle = -1;
      let from: Quad;
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const { quad: q, frame: f } = latest.current;
          const at = { x: (e.nativeEvent.locationX - f.x) / f.w, y: (e.nativeEvent.locationY - f.y) / f.h };
          const handles = [...q, ...q.map((p, i) => between(p, q[(i + 1) % 4]))];
          const distance = handles.map((p) => Math.hypot((p.x - at.x) * f.w, (p.y - at.y) * f.h));
          const nearest = distance.indexOf(Math.min(...distance));
          handle = distance[nearest] < 64 ? nearest : -1;
          from = q;
          if (handle >= 0) setHeld(handles[handle]);
        },
        onPanResponderMove: (_, g) => {
          if (handle < 0) return;
          const { frame: f, onChange: change } = latest.current;
          const dx = g.dx / f.w;
          const dy = g.dy / f.h;
          const moved = handle < 4 ? [handle] : [handle - 4, (handle - 3) % 4];
          const next = from.map((p, i) => (moved.includes(i) ? { x: clamp(p.x + dx), y: clamp(p.y + dy) } : p)) as Quad;
          if (!isConvex(next)) return;
          setHeld(moved.length === 1 ? next[moved[0]] : between(next[moved[0]], next[moved[1]]));
          change(next);
        },
        onPanResponderRelease: () => setHeld(null),
        onPanResponderTerminate: () => setHeld(null),
      });
    })(),
  ).current;

  const px = quad.map((p) => ({ x: frame.x + p.x * frame.w, y: frame.y + p.y * frame.h }));
  const outline = `M${px.map((p) => `${p.x} ${p.y}`).join('L')}Z`;
  // Keep the magnifier away from the finger.
  const loupeLeft = held ? (held.x < 0.5 ? box.w - LOUPE - 10 : 10) : 0;

  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      accessibilityLabel="Page corners. Drag to adjust."
      {...responder.panHandlers}
    >
      <View pointerEvents="none" style={{ flex: 1 }}>
        <Image source={{ uri }} style={{ position: 'absolute', left: frame.x, top: frame.y, width: frame.w, height: frame.h }} contentFit="fill" />
        {box.w ? (
          <Svg width={box.w} height={box.h} style={{ position: 'absolute' }}>
            <Path d={`M0 0H${box.w}V${box.h}H0Z${outline}`} fillRule="evenodd" fill="#0C0D10" opacity={0.55} />
            <Path d={outline} fill="none" stroke="#FFC531" strokeWidth={2.5} strokeLinejoin="round" />
            {px.map((p, i) => {
              const m = between(p, px[(i + 1) % 4]);
              const angle = (Math.atan2(px[(i + 1) % 4].y - p.y, px[(i + 1) % 4].x - p.x) * 180) / Math.PI;
              return (
                <Path key={`e${i}`} d="M-13 0H13" transform={`translate(${m.x} ${m.y}) rotate(${angle})`} stroke="#FFC531" strokeWidth={8} strokeLinecap="round" />
              );
            })}
            {px.map((p, i) => (
              <Circle key={i} cx={p.x} cy={p.y} r={12} fill="#FFFFFF" stroke="#FFC531" strokeWidth={5} />
            ))}
          </Svg>
        ) : null}
        {held ? (
          <View style={{ position: 'absolute', top: 10, left: loupeLeft, width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2, overflow: 'hidden', borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: '#0C0D10' }}>
            <Image
              source={{ uri }}
              contentFit="fill"
              style={{
                position: 'absolute',
                width: frame.w * LOUPE_ZOOM,
                height: frame.h * LOUPE_ZOOM,
                left: LOUPE / 2 - 3 - held.x * frame.w * LOUPE_ZOOM,
                top: LOUPE / 2 - 3 - held.y * frame.h * LOUPE_ZOOM,
              }}
            />
            <Svg width={LOUPE} height={LOUPE} style={{ position: 'absolute', left: -3, top: -3 }}>
              <Path d={`M${LOUPE / 2 - 13} ${LOUPE / 2}H${LOUPE / 2 + 13}M${LOUPE / 2} ${LOUPE / 2 - 13}V${LOUPE / 2 + 13}`} stroke="#FFC531" strokeWidth={2.5} />
            </Svg>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Crossed corners would turn the page inside out. */
function isConvex(q: Quad): boolean {
  return q.every((a, i) => {
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0.002;
  });
}
