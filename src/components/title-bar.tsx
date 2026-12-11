import { View, type JSX, type StyleProp, type ViewStyle } from "nsh";
import { Dialog } from "nsh/base";
import { systemBarInsets } from "../lib/system-bars";
import { titleBarHeight } from "../lib/title-bar";

/**
 * Modals sit in a layer over the whole window, the app-drawn window header included. Every modal
 * that fills the window uses these so the header stays visible, draggable and clickable:
 *
 * - `<TitleBarGap />` first in a full-window modal: a transparent strip as tall as the header that
 *   still drags the window (the caption buttons Windows draws keep working over it).
 * - `belowTitleBar()` on what fills the rest: the dark backdrop, a full-screen sheet.
 * - `PopupDialog` for a centered popup: it has both.
 */
export function TitleBarGap() {
  return (
    <If when={titleBarHeight() > 0}>
      <View
        testID="title-bar-gap"
        class="absolute inset-x-0 top-0"
        style={{ height: titleBarHeight() }}
        desktop={{ windowDrag: true }}
      />
    </If>
  );
}

/** Fills the modal below the window header (absolute, like `inset-0` with the header left out). */
export function belowTitleBar(): ViewStyle {
  return { position: "absolute", left: 0, right: 0, bottom: 0, top: titleBarHeight() };
}

/**
 * On a full-window `Dialog` that centers its panel: centers it in the area below the header, over
 * its `belowTitleBar()` backdrop. `padding` is the Dialog's own top and bottom padding, which this
 * replaces; on Android it also keeps the panel clear of the status and navigation bars.
 */
export function centerBelowTitleBar(padding = 0): ViewStyle {
  const bars = systemBarInsets();
  return { paddingTop: titleBarHeight() + bars.top + padding, paddingBottom: bars.bottom + padding };
}

/**
 * A centered popup over a dark backdrop, below the window header: a `Dialog` whose layer covers the
 * whole window, with `TitleBarGap` so the header still drags the window while it is open. A press
 * on the backdrop, Escape and back close it (`onClose`). `class` and `style` style the panel.
 */
export function PopupDialog(props: {
  testID?: string;
  open: boolean;
  label: string;
  role?: "dialog" | "alertdialog";
  onClose: () => void;
  class?: string;
  style?: StyleProp<ViewStyle>;
  children?: JSX.Element;
}) {
  return (
    <Dialog
      testID={props.testID}
      open={props.open}
      animation="fade"
      role={props.role}
      accessibilityLabel={props.label}
      onOpenChange={({ open }) => {
        if (!open) props.onClose();
      }}
      class="size-full items-center justify-center p-6"
      style={centerBelowTitleBar(24)}
    >
      <TitleBarGap />
      <View class="bg-black/50" style={belowTitleBar()} focusable={false} onPress={() => props.onClose()} />
      <View class={`w-full ${props.class ?? ""}`} style={props.style}>
        {props.children}
      </View>
    </Dialog>
  );
}
