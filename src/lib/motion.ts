import { batch, computed, effect, signal, type ViewStyle } from "nsh";

/** The app's easing: fast out, gentle landing. */
export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)" as const;
/** For things leaving: gathers speed as it goes. */
export const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)" as const;

/**
 * Keeps something mounted while it animates out.
 * `mounted`: render it; `shown`: it is (or is moving to) its open state.
 * On open it mounts one frame at its closed state first, so the transition has a start.
 */
export function presence(open: () => boolean, exitMs: number) {
  // `entered` and `leaving` follow `open` late, written only from timers: so no effect writes
  // a signal as it runs. `entered` turns on one frame after opening; `leaving` stays on until
  // the closing transition has ended (closed before it ever showed, it goes at once).
  const entered = signal(open());
  const leaving = signal(open());
  effect(() => {
    const want = open();
    const frame = setTimeout(() => {
      if (want) batch(() => (entered.set(true), leaving.set(true)));
      else entered.set(false);
    }, 16);
    const exit = want ? undefined : setTimeout(() => leaving.set(false), exitMs + 50);
    return () => {
      clearTimeout(frame);
      clearTimeout(exit);
    };
  });
  const mounted = computed(() => open() || leaving());
  const shown = computed(() => open() && entered());
  return { mounted, shown };
}

/** Opacity and a short slide, eased in and out with the app's curves. */
export function fadeSlideStyle(
  shown: boolean,
  options: { x?: number; y?: number; ms?: number } = {},
): ViewStyle {
  const ms = options.ms ?? 280;
  return {
    opacity: shown ? 1 : 0,
    transform: [{ translateX: shown ? 0 : (options.x ?? 0) }, { translateY: shown ? 0 : (options.y ?? 0) }],
    transitionProperty: "opacity, transform",
    transitionDuration: ms,
    transitionTimingFunction: shown ? EASE_OUT : EASE_IN,
  };
}
