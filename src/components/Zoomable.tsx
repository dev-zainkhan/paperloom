import { type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** Pinch and double-tap to zoom. While zoomed out, a sideways swipe calls onSwipe. */
export function Zoomable({ children, onSwipe }: { children: ReactNode; onSwipe?: (step: 1 | -1) => void }) {
  const { width } = useWindowDimensions();
  const scale = useSharedValue(1);
  const base = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const from = useSharedValue({ x: 0, y: 0 });
  const swipe = (step: 1 | -1) => onSwipe?.(step);

  const reset = () => {
    'worklet';
    scale.value = withTiming(1);
    x.value = withTiming(0);
    y.value = withTiming(0);
  };
  const pinch = Gesture.Pinch()
    .onStart(() => {
      base.value = scale.value;
    })
    .onUpdate((e) => {
      scale.value = Math.min(6, Math.max(0.8, base.value * e.scale));
    })
    .onEnd(() => {
      if (scale.value < 1.05) reset();
    });
  const pan = Gesture.Pan()
    .minDistance(8)
    .onStart(() => {
      from.value = { x: x.value, y: y.value };
    })
    .onUpdate((e) => {
      x.value = scale.value > 1 ? from.value.x + e.translationX : e.translationX * 0.6;
      if (scale.value > 1) y.value = from.value.y + e.translationY;
    })
    .onEnd((e) => {
      if (scale.value > 1.02) return;
      x.value = withTiming(0);
      if (Math.abs(e.translationX) > width * 0.22) scheduleOnRN(swipe, e.translationX < 0 ? 1 : -1);
    });
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1.05) reset();
      else scale.value = withTiming(2.5);
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));
  return (
    <GestureDetector gesture={Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan))}>
      <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>
    </GestureDetector>
  );
}
