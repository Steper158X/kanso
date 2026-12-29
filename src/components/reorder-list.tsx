import { batch, cleanup, computed, effect, List, signal, Text, untracked, View, type JSX, type ListRef } from "nsh";
import { Haptics } from "nsh/mobile";
import { Button } from "./button";
import { t } from "../i18n";
import { movedIndex, moveItem } from "../lib/move-item";
import { Icon } from "./icon";
import { floatingScrollInset } from "./player-bar";

const ROW_HEIGHT = 56;
const SCROLL_EDGE = 48;
const BOTTOM_PADDING = 16;

/** How long a finger (or the mouse) is held on a row before it lifts, in milliseconds. */
const HOLD_MS = 400;
/** The mouse can also drag a row at once, without holding it first. Off: the mouse holds like a finger. */
const MOUSE_DRAGS_AT_ONCE = true;
/** How far the mouse moves, pressed, before that is a drag and not a click. */
const MOUSE_DRAG_DISTANCE = 4;
/** A mouse drag that never went further than this and changed nothing was a click with an unsteady hand. */
const CLICK_SLOP = 10;

type ReorderListProps<T> = {
  testID?: string;
  items: T[];
  keyOf: (item: T) => string;
  /** The space one row takes, with the gap under it: every row has the same. */
  rowHeight?: number;
  footer?: () => JSX.Element;
  empty?: JSX.Element;
} & (
  | {
      /** Rows with a handle to drag and up/down buttons. Gets the whole new order. */
      onChange: (items: T[]) => void;
      label: (item: T) => string;
      children: (item: T) => JSX.Element;
      onMove?: undefined;
    }
  | {
      /**
       * Rows that are lifted themselves: held for a moment, or dragged with the mouse. Told which
       * row went where, so the list may change (songs added or removed) while a row is dragged.
       */
      onMove: (from: number, to: number) => void;
      onPress: (index: number) => void;
      /** `index` is the item's place in `items`, also while the rows on screen are being rearranged. */
      children: (item: T, index: () => number) => JSX.Element;
      /** Buttons at the row's end, outside the part that is pressed and dragged. */
      trailing?: (item: T, index: () => number) => JSX.Element;
      rowClass?: (index: number) => string;
      /** The start of each row's testID. */
      rowID: string;
      gap?: number;
      padding?: { horizontal: number; top: number; bottom: number };
    }
);

export function ReorderList<T>(props: ReorderListProps<T>) {
  type Row = { item: T; key: number; testKey: string };
  type Drag = {
    rows: Row[];
    key: number;
    start: number;
    index: number;
    startY: number;
    pageY: number;
    startScroll: number;
    /** The furthest the pointer went from where it was pressed. */
    travel: number;
    top?: number;
  };
  let nextKey = 0;
  let identities: Row[] = [];
  const rows = computed(() => {
    const previous = new Map<T, Row[]>();
    for (let i = identities.length - 1; i >= 0; i--) {
      const row = identities[i];
      const matches = previous.get(row.item);
      if (matches) matches.push(row);
      else previous.set(row.item, [row]);
    }
    const same = props.items.map((item) => previous.get(item)?.pop());
    // An item edited in place (a song just liked) is a new object: its row stays the same one.
    const edited = new Map<string, Row[]>();
    for (const matches of previous.values()) {
      for (const row of matches) {
        const name = props.keyOf(row.item);
        const rest = edited.get(name);
        if (rest) rest.push(row);
        else edited.set(name, [row]);
      }
    }
    const counts = new Map<string, number>();
    identities = props.items.map((item, index) => {
      const name = props.keyOf(item);
      const occurrence = counts.get(name) ?? 0;
      counts.set(name, occurrence + 1);
      const existing = same[index];
      if (existing) return existing;
      const before = edited.get(name)?.shift();
      if (before) return { ...before, item };
      const key = nextKey++;
      return { item, key, testKey: occurrence ? `${name}:${key}` : name };
    });
    return identities;
  });
  /** The key of the row being dragged, and where it would drop. */
  const dragging = signal<number | null>(null);
  const target = signal(0);
  const offset = signal(0);
  /** The key of a row held long enough to be dragged, not moved yet. */
  const held = signal<number | null>(null);
  let drag: Drag | undefined;
  let candidate: { index: number; target: number; time: number } | undefined;
  let pressed: { key: number; pageY: number; mouse: boolean } | undefined;
  /** The press under way became a drag, so letting go is not a click. */
  let dragged = false;
  let list: ListRef | undefined;
  let scroll = 0;
  let height = 0;
  let frame: number | undefined;
  let previousFrame: number | undefined;
  const rowHeight = () => props.rowHeight ?? ROW_HEIGHT;
  const padding = () =>
    (props.onMove && props.padding) || { horizontal: 8, top: 0, bottom: BOTTOM_PADDING };
  const inset = () => (props.onMove ? undefined : floatingScrollInset());
  /** Where the dragged row is in `items`, -1 without one. */
  const origin = computed(() => {
    const key = dragging();
    return key === null ? -1 : rows().findIndex((row) => row.key === key);
  });
  const shown = computed(() => (origin() < 0 ? rows() : moveItem(rows(), origin(), target())));
  /** The place in `items` of the row shown at `index`. */
  const itemIndex = (index: number) =>
    origin() < 0 ? index : movedIndex(index, Math.min(target(), rows().length - 1), origin());

  function begin(index: number, startY: number, pageY: number) {
    const current = rows();
    if (!current[index] || current.length < 2) return;
    const started: Drag = {
      rows: current,
      key: current[index].key,
      start: index,
      index,
      startY,
      pageY,
      startScroll: scroll,
      travel: 0,
    };
    drag = started;
    batch(() => {
      target.set(index);
      dragging.set(started.key);
    });
    move();
    void list?.measure().then((layout) => {
      if (!layout || drag !== started) return;
      started.top = layout.pagePosition.y;
      height = layout.bounds.size.height;
      autoscroll();
    });
  }

  /** Keeps the dragged row under the pointer, between the same rows, once `items` has changed. */
  function followItems() {
    const current = rows();
    if (!drag || current === drag.rows) return;
    const start = current.findIndex((row) => row.key === drag!.key);
    if (start < 0 || !props.onMove) {
      end(false);
      return;
    }
    const shift = start - drag.start;
    drag.rows = current;
    drag.start = start;
    drag.index = Math.max(0, Math.min(current.length - 1, drag.index + shift));
    target.set(drag.index);
    if (shift) {
      // Scrolled along, so nothing jumps; at the top, where it cannot, the row keeps its neighbours.
      const before = scroll;
      scroll = Math.max(0, scroll + shift * rowHeight());
      drag.startScroll += scroll - before;
      list?.scrollToOffset({ offset: scroll, animated: false });
    }
  }

  effect(() => {
    rows();
    queueMicrotask(() => untracked(followItems));
  });

  function move() {
    followItems();
    if (!drag) return;
    const size = rowHeight();
    drag.travel = Math.max(drag.travel, Math.abs(drag.pageY - drag.startY));
    const dy = drag.pageY - drag.startY + scroll - drag.startScroll;
    const next = Math.max(0, Math.min(drag.rows.length - 1, drag.start + Math.round(dy / size)));
    drag.index = next;
    batch(() => {
      target.set(next);
      offset.set(Math.max(-size, Math.min(size, dy - (next - drag!.start) * size)));
    });
  }

  function autoscroll() {
    if (!drag || drag.top === undefined || frame !== undefined) return;
    const y = drag.pageY - drag.top;
    const speed = Math.max(-1, Math.min(1, y < SCROLL_EDGE
      ? (y - SCROLL_EDGE) / SCROLL_EDGE
      : Math.max(0, y - height + SCROLL_EDGE) / SCROLL_EDGE));
    const maxScroll = Math.max(0, padding().top + drag.rows.length * rowHeight() + padding().bottom + (inset()?.bottom ?? 0) - height);
    if (speed === 0 || (speed < 0 ? scroll <= 0 : scroll >= maxScroll)) {
      previousFrame = undefined;
      return;
    }
    frame = requestAnimationFrame((time) => {
      frame = undefined;
      const elapsed = previousFrame === undefined ? 16 : Math.min(32, time - previousFrame);
      previousFrame = time;
      list?.scrollToOffset({ offset: Math.max(0, Math.min(maxScroll, scroll + speed * elapsed * 0.75)), animated: false });
      autoscroll();
    });
  }

  function save(from: number, to: number) {
    const next = moveItem(rows(), from, to);
    identities = next;
    if (props.onMove) props.onMove(from, to);
    else props.onChange(next.map((row) => row.item));
  }

  function end(apply: boolean) {
    if (apply) followItems();
    const finished = drag;
    drag = undefined;
    pressed = undefined;
    cancelAnimationFrame(frame);
    frame = previousFrame = undefined;
    const lifted = held() !== null;
    batch(() => {
      held.set(null);
      dragging.set(null);
      offset.set(0);
      if (apply && finished && finished.index !== finished.start) save(finished.start, finished.index);
    });
    if (apply && finished && !lifted && finished.travel <= CLICK_SLOP && finished.index === finished.start) {
      press(finished.start);
    }
  }

  function press(index: number) {
    if (props.onMove) props.onPress(index);
  }

  /** A press that ends without a drag puts the row back down. */
  function letGo() {
    if (drag) return;
    pressed = undefined;
    held.set(null);
  }

  const canLift = (pageY: number) =>
    !!pressed &&
    !drag &&
    (held() === pressed.key ||
      (MOUSE_DRAGS_AT_ONCE && pressed.mouse && Math.abs(pageY - pressed.pageY) > MOUSE_DRAG_DISTANCE));

  cleanup(() => cancelAnimationFrame(frame));

  const label = (item: T) => (props.onMove ? "" : props.label(item));

  function step(index: number, by: -1 | 1) {
    const current = rows();
    const to = index + by;
    if (drag || to < 0 || to >= current.length) return;
    save(index, to);
  }

  return (
    <View
      class="flex-1"
      onStartShouldSetResponder={(e) => !drag && candidate?.target === e.target && candidate.time === e.timestamp}
      onMoveShouldSetResponder={(e) => canLift(e.pageY)}
      onResponderGrant={(e) => {
        if (pressed) {
          dragged = true;
          begin(rows().findIndex((row) => row.key === pressed!.key), pressed.pageY, e.pageY);
          return true;
        }
        if (!candidate) return;
        begin(candidate.index, e.pageY, e.pageY);
        candidate = undefined;
        return true;
      }}
      onResponderMove={(e) => {
        if (!drag) return;
        drag.pageY = e.pageY;
        move();
        autoscroll();
      }}
      onResponderRelease={() => end(true)}
      onResponderTerminate={() => end(false)}
      onResponderTerminationRequest={() => false}
    >
      <List
        testID={props.testID}
        each={shown()}
        keyExtractor={(row) => String(row.key)}
        estimatedItemSize={rowHeight()}
        ref={(ref) => { list = ref; }}
        class="flex-1"
        contentStyle={{ paddingHorizontal: padding().horizontal, paddingTop: padding().top, paddingBottom: padding().bottom }}
        contentInset={inset()}
        scrollbarInset={inset()}
        scrollable={dragging() === null && held() === null}
        onScroll={({ offset, size }) => {
          scroll = offset.y;
          height = size.height;
          move();
        }}
        footer={props.footer}
        empty={props.empty ?? <Text class="p-6 text-center text-muted-foreground">{t("playlist.emptyTitle")}</Text>}
      >
        {(row, index) => {
          const active = () => dragging() === row().key;
          if (props.onMove) {
            const lifted = () => active() || held() === row().key;
            const place = () => itemIndex(index());
            return (
              <View
                style={{
                  height: rowHeight(),
                  paddingBottom: props.gap ?? 0,
                  ...(lifted() ? { transform: [{ translateY: active() ? offset() : 0 }], zIndex: 10 } : {}),
                }}
              >
                <View
                  testID={`${props.rowID}-${row().testKey}`}
                  class={`flex-1 flex-row items-center gap-3 rounded-(--radius) border px-2 ${
                    lifted() ? "border-primary bg-muted shadow-xl" : `border-transparent hover:bg-foreground/5 ${props.rowClass?.(place()) ?? ""}`
                  }`}
                >
                  <View
                    testID={`${props.rowID}-main-${row().testKey}`}
                    role="button"
                    class={`h-full min-w-0 flex-1 flex-row items-center gap-3 ${active() ? "cursor-grabbing" : "cursor-pointer"}`}
                    delayLongPress={HOLD_MS}
                    onTouchStart={(e) => {
                      if (drag) return;
                      dragged = false;
                      pressed = { key: row().key, pageY: e.pageY, mouse: e.pointerType === "mouse" };
                    }}
                    onTouchEnd={letGo}
                    onTouchCancel={letGo}
                    onPress={() => {
                      if (!dragged) press(place());
                    }}
                    onLongPress={() => {
                      if (!pressed || drag || rows().length < 2) return;
                      held.set(pressed.key);
                      if (!pressed.mouse) Haptics.impact("medium");
                    }}
                  >
                    {props.children(row().item, place)}
                  </View>
                  {props.trailing?.(row().item, place)}
                </View>
              </View>
            );
          }
          return (
            <View
              testID={`reorder-${row().testKey}`}
              class={`flex-row items-center gap-1 rounded-(--radius) ${active() ? "bg-muted" : ""}`}
              style={{ height: ROW_HEIGHT, ...(active() ? { transform: [{ translateY: offset() }], zIndex: 10 } : {}) }}
            >
              <View
                testID={`drag-${row().testKey}`}
                accessibilityLabel={t("playlist.dragToReorder")}
                class={`px-2 py-3 ${active() ? "cursor-grabbing" : "cursor-grab"}`}
                onTouchStart={(e) => { candidate = { index: index(), target: e.target, time: e.timestamp }; }}
              >
                <Icon name="GripVertical" size={18} color="muted-foreground" />
              </View>
              <View class="min-w-0 flex-1">{(props.children as (item: T) => JSX.Element)(row().item)}</View>
              <Button
                testID={`move-up-${row().testKey}`}
                accessibilityLabel={`${t("playlist.moveUp")}: ${label(row().item)}`}
                disabled={index() === 0}
                class="rounded-full p-2 active:bg-muted disabled:opacity-30"
                onPress={() => step(index(), -1)}
              >
                <Icon name="ChevronUp" size={16} color="muted-foreground" />
              </Button>
              <Button
                testID={`move-down-${row().testKey}`}
                accessibilityLabel={`${t("playlist.moveDown")}: ${label(row().item)}`}
                disabled={index() === shown().length - 1}
                class="rounded-full p-2 active:bg-muted disabled:opacity-30"
                onPress={() => step(index(), 1)}
              >
                <Icon name="ChevronDown" size={16} color="muted-foreground" />
              </Button>
            </View>
          );
        }}
      </List>
    </View>
  );
}
