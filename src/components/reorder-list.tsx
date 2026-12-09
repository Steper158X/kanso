import { Scroll, signal, Text, View, type JSX } from "nsh";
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

/**
 * Rows put in order by dragging their handle (StepUnder's playlist rows,
 * dragged with solid-dnd), or with the up and down buttons beside it for
 * keyboards and screen readers. `onChange` hears the new order when a drag
 * ends or a button is pressed.
 */
export function ReorderList<T>(props: {
  testID?: string;
  items: T[];
  keyOf: (item: T) => string;
  label: (item: T) => string;
  onChange: (items: T[]) => void;
  children: (item: T) => JSX.Element;
}) {
  /** The order while a drag is under way; `null` between drags. */
  const draft = signal<T[] | null>(null);
  const dragging = signal<string | null>(null);
  /** How far the dragged row sits from its slot, in points. */
  const offset = signal(0);
  let rowHeight = 56;
  let startY = 0;
  let startIndex = 0;

  const shown = () => draft() ?? props.items;

  function begin(key: string, pageY: number) {
    startIndex = props.items.findIndex((item) => props.keyOf(item) === key);
    if (startIndex < 0) return;
    startY = pageY;
    draft.set(props.items);
    dragging.set(key);
    offset.set(0);
  }

  function move(pageY: number) {
    const current = draft();
    if (!current) return;
    const dy = pageY - startY;
    const target = Math.max(0, Math.min(current.length - 1, startIndex + Math.round(dy / rowHeight)));
    const at = current.findIndex((item) => props.keyOf(item) === dragging());
    if (at !== target) draft.set(moveItem(current, at, target));
    offset.set(dy - (target - startIndex) * rowHeight);
  }

  function end() {
    const current = draft();
    draft.set(null);
    dragging.set(null);
    offset.set(0);
    if (current && current.some((item, index) => item !== props.items[index])) props.onChange(current);
  }

  function step(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= props.items.length) return;
    props.onChange(moveItem(props.items, index, to));
  }

  return (
    <Scroll
      testID={props.testID}
      class="flex-1"
      contentClass="px-2 pb-4"
      contentInset={floatingScrollInset()}
      scrollbarInset={floatingScrollInset()}
      scrollable={dragging() === null}
    >
      <Each of={shown()}>
        {(item, index) => {
          const key = () => props.keyOf(item());
          const active = () => dragging() === key();
          return (
            <View
              testID={`reorder-${key()}`}
              class={`flex-row items-center gap-1 rounded-(--radius) ${active() ? "bg-muted" : ""}`}
              style={active() ? { transform: [{ translateY: offset() }], zIndex: 10 } : undefined}
              onLayout={({ bounds }) => {
                if (bounds.size.height > 0) rowHeight = bounds.size.height;
              }}
            >
              <View
                testID={`drag-${key()}`}
                accessibilityLabel={t("playlist.dragToReorder")}
                class={`px-2 py-3 ${active() ? "cursor-grabbing" : "cursor-grab"}`}
                onStartShouldSetResponder={() => true}
                onResponderGrant={(e) => {
                  begin(key(), e.pageY);
                  return true;
                }}
                onResponderMove={(e) => move(e.pageY)}
                onResponderRelease={() => end()}
                onResponderTerminate={() => end()}
                onResponderTerminationRequest={() => false}
              >
                <Icon name="GripVertical" size={18} color="muted-foreground" />
              </View>
              <View class="flex-1">{props.children(item())}</View>
              <Button
                testID={`move-up-${key()}`}
                accessibilityLabel={`${t("playlist.moveUp")}: ${props.label(item())}`}
                disabled={index() === 0}
                class="rounded-full p-2 active:bg-muted disabled:opacity-30"
                onPress={() => step(index(), -1)}
              >
                <Icon name="ChevronUp" size={16} color="muted-foreground" />
              </Button>
              <Button
                testID={`move-down-${key()}`}
                accessibilityLabel={`${t("playlist.moveDown")}: ${props.label(item())}`}
                disabled={index() === shown().length - 1}
                class="rounded-full p-2 active:bg-muted disabled:opacity-30"
                onPress={() => step(index(), 1)}
              >
                <Icon name="ChevronDown" size={16} color="muted-foreground" />
              </Button>
            </View>
          );
        }}
      </Each>
      <If when={!shown().length}>
        <Text class="p-6 text-center text-muted-foreground">{t("playlist.emptyTitle")}</Text>
      </If>
    </Scroll>
  );
}
