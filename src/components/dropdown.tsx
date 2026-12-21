import { View, Text, type JSX } from "nsh";
import { ContextMenu, Menu, MenuItem, MenuSeparator, Submenu } from "nsh/base";
import { glassMenuMacos, glassMenuStyle, glassMenuWindows } from "../lib/glass";
import { sheetBottomClass } from "../lib/system-bars";
import { Icon, type IconName } from "./icon";

export type DropdownEntry =
  | {
      id: string;
      label: string;
      icon?: IconName;
      destructive?: boolean;
      /** A checkable item: a check shows while true. */
      checked?: boolean;
      /** Opens these items beside it. */
      items?: DropdownEntry[];
    }
  | "separator";

const POPUP =
  "min-w-56 rounded-xl border border-border bg-popover p-1.5 shadow-2xl " +
  `transition-[opacity,transform] duration-150 ease-out ${sheetBottomClass}`;
const POPUP_START = "opacity-0 scale-95 -translate-y-1";
const POPUP_END = "opacity-0 scale-95";
const ITEM =
  "group flex-row items-center gap-3 rounded-lg px-2.5 py-2 cursor-pointer " +
  "hover:bg-foreground/8 focus:bg-foreground/8 active:bg-foreground/12 disabled:opacity-40 " +
  "data-destructive:hover:bg-destructive/12 data-destructive:focus:bg-destructive/12";

function Row(props: { entry: Exclude<DropdownEntry, "separator">; submenu?: boolean }) {
  const destructive = () => !!props.entry.destructive;
  return (
    <>
      <View class="w-5 items-center">
        <If when={props.entry.icon}>
          <Icon name={props.entry.icon!} size={16} color={destructive() ? "destructive" : "muted-foreground"} />
        </If>
      </View>
      <Text
        class={`flex-1 line-clamp-1 text-sm ${
          destructive() ? "text-destructive" : "text-popover-foreground"
        }`}
      >
        {props.entry.label}
      </Text>
      <If when={props.entry.checked}>
        <Icon name="Check" size={15} color="primary" />
      </If>
      <If when={props.submenu}>
        <Icon name="ChevronRight" size={15} color="muted-foreground" />
      </If>
    </>
  );
}

function Entries(props: { entries: DropdownEntry[]; onSelect: (id: string) => void }) {
  return (
    <Each of={props.entries}>
      {(entry) => (
        <If
          when={entry() !== "separator"}
          else={<MenuSeparator class="mx-2 my-1 h-px bg-border/70" />}
        >
          <If
            when={(entry() as Exclude<DropdownEntry, "separator">).items}
            else={
              <MenuItem
                class={ITEM}
                destructive={(entry() as Exclude<DropdownEntry, "separator">).destructive}
                onSelect={() => props.onSelect((entry() as Exclude<DropdownEntry, "separator">).id)}
              >
                <Row entry={entry() as Exclude<DropdownEntry, "separator">} />
              </MenuItem>
            }
          >
            <Submenu
              offset={6}
              trigger={
                <View class={ITEM}>
                  <Row entry={entry() as Exclude<DropdownEntry, "separator">} submenu />
                </View>
              }
            >
              <Entries entries={(entry() as Exclude<DropdownEntry, "separator">).items!} onSelect={props.onSelect} />
            </Submenu>
          </If>
        </If>
      )}
    </Each>
  );
}

/** A "more" menu drawn by the app: rounded popup, icons, separators, submenus and a short fade-and-scale entrance. */
export function Dropdown(props: {
  entries: DropdownEntry[];
  onSelect: (id: string) => void;
  /** What the trigger shows (an icon). */
  children: JSX.Element;
  accessibilityLabel: string;
  testID?: string;
  class?: string;
  disabled?: boolean;
  align?: "start" | "center" | "end";
}) {
  const trigger = (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: props.disabled }}
      class={`cursor-pointer ${props.disabled ? "opacity-40" : ""} ${props.class ?? ""}`}
    >
      {props.children}
    </View>
  );
  return (
    <If when={!props.disabled} else={trigger}>
      <Menu
        trigger={trigger}
        align={props.align ?? "end"}
        offset={6}
        margin={8}
        popupClass={POPUP}
        popupStyle={glassMenuStyle()}
        popupWindows={glassMenuWindows()}
        popupMacos={glassMenuMacos()}
        popupStartingClass={POPUP_START}
        popupEndingClass={POPUP_END}
      >
        <Entries entries={props.entries} onSelect={props.onSelect} />
      </Menu>
    </If>
  );
}

/** The same menu as `Dropdown`, opened by a right click (a held finger on touch screens) on `children`. */
export function ContextDropdown(props: {
  entries: () => DropdownEntry[];
  onSelect: (id: string) => void;
  children: JSX.Element;
  disabled?: boolean;
}) {
  return (
    <ContextMenu
      trigger={props.children}
      disabled={props.disabled}
      offset={2}
      margin={8}
      popupClass={POPUP}
      popupStyle={glassMenuStyle()}
      popupWindows={glassMenuWindows()}
      popupMacos={glassMenuMacos()}
      popupStartingClass={POPUP_START}
      popupEndingClass={POPUP_END}
    >
      <Entries entries={props.entries()} onSelect={props.onSelect} />
    </ContextMenu>
  );
}
