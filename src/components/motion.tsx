import { createMotion, effect, untracked, View, type JSX, type MotionSpec, type StyleProp, type ViewStyle } from "nsh";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Fades in while gliding from `x` / `y` points away, with a little scale when `scale` is set. */
export function enterFrom(options: { x?: number; y?: number; scale?: number; duration?: number; delay?: number }): MotionSpec {
  return {
    keyframes: {
      opacity: [0, 1],
      translateX: [options.x ?? 0, 0],
      translateY: [options.y ?? 0, 0],
      scale: [options.scale ?? 1, 1],
    },
    duration: options.duration ?? 320,
    delay: options.delay,
    easing: EASE_OUT,
  };
}

/** A short pop that draws the eye to a change (a counter that went up). */
export const pop: MotionSpec = {
  keyframes: { scale: [1, 1.25, 1] },
  duration: 260,
  easing: EASE_OUT,
};

/**
 * Plays `motion` when it mounts, and again whenever `replayOn` returns a new value
 * (a track id, a count), so content that swaps in place animates too.
 */
export function Animate(props: {
  motion: MotionSpec;
  replayOn?: () => unknown;
  class?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: JSX.Element;
}) {
  const motion = createMotion({ enter: props.motion });
  if (props.replayOn) {
    let first = true;
    let last: unknown;
    effect(() => {
      const key = props.replayOn!();
      if (first) {
        first = false;
        last = key;
        return;
      }
      if (key === last) return;
      last = key;
      untracked(() => void motion.play(props.motion));
    });
  }
  return (
    <View testID={props.testID} class={props.class} style={[props.style, motion.style]}>
      {props.children}
    </View>
  );
}
