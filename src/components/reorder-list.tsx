import { cleanup, computed, List, signal, Text, View, type JSX, type ListRef } from "nsh";
import { Button } from "./button";
import { t } from "../i18n";
import { Icon } from "./icon";
import { floatingScrollInset } from "./player-bar";

/** `items` with the one at `from` moved to `to`. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return items;
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

const ROW_HEIGHT = 56;
const SCROLL_EDGE = 48;
const BOTTOM_PADDING = 16;

export function ReorderList<T>(props: {
  testID?: string;
  items: T[];
  keyOf: (item: T) => string;
  label: (item: T) => string;
  onChange: (items: T[]) => void;
  children: (item: T) => JSX.Element;
}) {
  type Row = { item: T; key: number; testKey: string };
  type Drag = {
    rows: Row[];
    start: number;
    index: number;
    startY: number;
    pageY: number;
    startScroll: number;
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
    const counts = new Map<string, number>();
    identities = props.items.map((item) => {
      const name = props.keyOf(item);
      const occurrence = counts.get(name) ?? 0;
      counts.set(name, occurrence + 1);
      const existing = previous.get(item)?.pop();
      if (existing) return existing;
      const key = nextKey++;
      return { item, key, testKey: occurrence ? `${name}:${key}` : name };
    });
    return identities;
  });
  const draft = signal<Row[] | null>(null);
  const dragging = signal<number | null>(null);
  const offset = signal(0);
  let drag: Drag | undefined;
  let candidate: { index: number; target: number; time: number } | undefined;
  let list: ListRef | undefined;
  let scroll = 0;
  let height = 0;
  let frame: number | undefined;
  let previousFrame: number | undefined;
  const shown = () => draft() ?? rows();

  function begin(index: number, pageY: number) {
    const current = rows();
    if (!current[index] || current.length < 2) return;
    const started: Drag = { rows: current, start: index, index, startY: pageY, pageY, startScroll: scroll };
    drag = started;
    dragging.set(current[index].key);
    void list?.measure().then((layout) => {
      if (!layout || drag !== started) return;
      started.top = layout.pagePosition.y;
      height = layout.bounds.size.height;
      autoscroll();
    });
  }

  function move() {
    if (!drag) return;
    const dy = drag.pageY - drag.startY + scroll - drag.startScroll;
    const target = Math.max(0, Math.min(drag.rows.length - 1, drag.start + Math.round(dy / ROW_HEIGHT)));
    if (drag.index !== target) {
      draft.set(moveItem(shown(), drag.index, target));
      drag.index = target;
    }
    offset.set(Math.max(-ROW_HEIGHT, Math.min(ROW_HEIGHT, dy - (target - drag.start) * ROW_HEIGHT)));
  }

  function autoscroll() {
    if (!drag || drag.top === undefined || frame !== undefined) return;
    const y = drag.pageY - drag.top;
    const speed = Math.max(-1, Math.min(1, y < SCROLL_EDGE
      ? (y - SCROLL_EDGE) / SCROLL_EDGE
      : Math.max(0, y - height + SCROLL_EDGE) / SCROLL_EDGE));
    const maxScroll = Math.max(0, drag.rows.length * ROW_HEIGHT + BOTTOM_PADDING + floatingScrollInset().bottom - height);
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

  function save(next: Row[]) {
    identities = next;
    props.onChange(next.map((row) => row.item));
  }

  function end(apply: boolean) {
    const next = draft();
    const finished = drag;
    drag = undefined;
    cancelAnimationFrame(frame);
    frame = previousFrame = undefined;
    draft.set(null);
    dragging.set(null);
    offset.set(0);
    if (apply && next && finished && rows() === finished.rows && finished.index !== finished.start) save(next);
  }

  cleanup(() => cancelAnimationFrame(frame));

  function step(index: number, by: -1 | 1) {
    const current = rows();
    const to = index + by;
    if (drag || to < 0 || to >= current.length) return;
    save(moveItem(current, index, to));
  }

  return (
    <View
      class="flex-1"
      onStartShouldSetResponder={(e) => !drag && candidate?.target === e.target && candidate.time === e.timestamp}
      onResponderGrant={(e) => {
        if (!candidate) return;
        begin(candidate.index, e.pageY);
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
        estimatedItemSize={ROW_HEIGHT}
        ref={(ref) => { list = ref; }}
        class="flex-1"
        contentStyle={{ paddingHorizontal: 8, paddingBottom: BOTTOM_PADDING }}
        contentInset={floatingScrollInset()}
        scrollbarInset={floatingScrollInset()}
        scrollable={dragging() === null}
        onScroll={({ offset, size }) => {
          scroll = offset.y;
          height = size.height;
          move();
        }}
        empty={<Text class="p-6 text-center text-muted-foreground">{t("playlist.emptyTitle")}</Text>}
      >
        {(row, index) => {
          const active = () => dragging() === row().key;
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
              <View class="min-w-0 flex-1">{props.children(row().item)}</View>
              <Button
                testID={`move-up-${row().testKey}`}
                accessibilityLabel={`${t("playlist.moveUp")}: ${props.label(row().item)}`}
                disabled={index() === 0}
                class="rounded-full p-2 active:bg-muted disabled:opacity-30"
                onPress={() => step(index(), -1)}
              >
                <Icon name="ChevronUp" size={16} color="muted-foreground" />
              </Button>
              <Button
                testID={`move-down-${row().testKey}`}
                accessibilityLabel={`${t("playlist.moveDown")}: ${props.label(row().item)}`}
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
