import { type ReactNode, useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const GAP = 12;
const PAD = 16;

interface Props {
  ids: string[];
  /** Height of a cell divided by its width. */
  ratio?: number;
  columns?: number;
  onReorder: (ids: string[]) => void;
  render: (id: string, index: number, size: { width: number; height: number }) => ReactNode;
  footer?: ReactNode;
}

const buzz = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

/** A scrolling grid of pages. Hold a page and drag it to change the order. */
export function PageGrid({ ids, ratio = 1.38, columns = 2, onReorder, render, footer }: Props) {
  const { width: screen } = useWindowDimensions();
  const width = Math.floor((screen - PAD * 2 - GAP * (columns - 1)) / columns);
  const height = Math.round(width * ratio);
  const rows = Math.ceil(ids.length / columns);

  const scroller = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useSharedValue(0);
  const viewport = useSharedValue(0);
  const order = useSharedValue<Record<string, number>>({});
  const dragging = useSharedValue('');
  const pull = useSharedValue(0);
  const contentHeight = PAD + rows * (height + GAP);

  useEffect(() => {
    order.value = Object.fromEntries(ids.map((id, i) => [id, i]));
  }, [ids, order]);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  // Keep scrolling while a page is held near the top or bottom edge.
  useFrameCallback(() => {
    if (!dragging.value || !pull.value) return;
    const limit = Math.max(0, contentHeight - viewport.value + 90);
    scrollTo(scroller, 0, Math.min(limit, Math.max(0, scrollY.value + pull.value)), false);
  });

  const commit = (map: Record<string, number>) => {
    const next = [...ids].sort((a, b) => map[a] - map[b]);
    if (next.some((id, i) => id !== ids[i])) onReorder(next);
  };

  return (
    <Animated.ScrollView
      ref={scroller}
      onScroll={onScroll}
      scrollEventThrottle={16}
      onLayout={(e) => {
        viewport.value = e.nativeEvent.layout.height;
      }}
      contentContainerStyle={{ paddingBottom: 110 }}
    >
      <View style={{ height: contentHeight }}>
        {ids.map((id, index) => (
          <Cell key={id} {...{ id, index, width, height, columns, order, dragging, pull, scrollY, viewport, total: ids.length, commit }}>
            {render(id, index, { width, height })}
          </Cell>
        ))}
      </View>
      {footer}
    </Animated.ScrollView>
  );
}

interface CellProps {
  id: string;
  index: number;
  total: number;
  width: number;
  height: number;
  columns: number;
  order: SharedValue<Record<string, number>>;
  dragging: SharedValue<string>;
  pull: SharedValue<number>;
  scrollY: SharedValue<number>;
  viewport: SharedValue<number>;
  commit: (map: Record<string, number>) => void;
  children: ReactNode;
}

function Cell({ id, index, total, width, height, columns, order, dragging, pull, scrollY, viewport, commit, children }: CellProps) {
  const place = (i: number) => {
    'worklet';
    return { x: PAD + (i % columns) * (width + GAP), y: PAD / 2 + Math.floor(i / columns) * (height + GAP) };
  };
  const start = place(index);
  const x = useSharedValue(start.x);
  const y = useSharedValue(start.y);
  const grab = useSharedValue({ x: 0, y: 0, scroll: 0 });
  const move = useSharedValue({ x: 0, y: 0 });
  const [lifted, setLifted] = useState(false);

  useAnimatedReaction(
    () => order.value[id] ?? index,
    (now, before) => {
      if (dragging.value === id) return;
      const to = place(now);
      const still = before === null;
      x.value = still ? to.x : withTiming(to.x, { duration: 180 });
      y.value = still ? to.y : withTiming(to.y, { duration: 180 });
    },
    [width, height, columns, index],
  );

  useAnimatedReaction(
    () => (dragging.value === id ? { m: move.value, s: scrollY.value } : null),
    (drag) => {
      if (!drag) return;
      x.value = grab.value.x + drag.m.x;
      y.value = grab.value.y + drag.m.y + drag.s - grab.value.scroll;
      const col = Math.min(columns - 1, Math.max(0, Math.round((x.value - PAD) / (width + GAP))));
      const row = Math.max(0, Math.round((y.value - PAD / 2) / (height + GAP)));
      const to = Math.min(total - 1, row * columns + col);
      const from = order.value[id];
      if (to === from) return;
      const next = { ...order.value };
      for (const key in next) {
        const at = next[key];
        if (from < to && at > from && at <= to) next[key] = at - 1;
        else if (from > to && at >= to && at < from) next[key] = at + 1;
      }
      next[id] = to;
      order.value = next;
    },
  );

  const pan = Gesture.Pan()
    .activateAfterLongPress(260)
    .onStart(() => {
      grab.value = { x: x.value, y: y.value, scroll: scrollY.value };
      move.value = { x: 0, y: 0 };
      dragging.value = id;
      scheduleOnRN(setLifted, true);
      scheduleOnRN(buzz);
    })
    .onUpdate((e) => {
      move.value = { x: e.translationX, y: e.translationY };
      const top = y.value - scrollY.value;
      pull.value = top < 20 ? -9 : top + height > viewport.value - 20 ? 9 : 0;
    })
    .onFinalize(() => {
      if (dragging.value !== id) return;
      dragging.value = '';
      pull.value = 0;
      const to = place(order.value[id]);
      x.value = withTiming(to.x, { duration: 160 });
      y.value = withTiming(to.y, { duration: 160 });
      scheduleOnRN(setLifted, false);
      scheduleOnRN(commit, order.value);
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: withTiming(dragging.value === id ? 1.05 : 1, { duration: 130 }) }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ position: 'absolute', width, height, zIndex: lifted ? 10 : 0 }, style]}>{children}</Animated.View>
    </GestureDetector>
  );
}
