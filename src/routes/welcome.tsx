import { computed, effect, Scroll, signal, Text, View, type JSX } from "nsh";
import { Button } from "../components/button";
import { Icon } from "../components/icon";
import { Animate, enterFrom } from "../components/motion";
import { PopupDialog } from "../components/title-bar";
import { t } from "../i18n";
import { loadFont } from "../lib/fonts";
import { glassPopoverStyle, isDark, isGlass } from "../lib/glass";
import { wideLayout } from "../lib/layout";
import {
  appLayout,
  font,
  FONTS,
  glassSupported,
  theme,
  uiStyle,
  welcome,
  type AppLayout,
  type Font,
  type Theme,
  type UiStyle,
} from "../state/settings";
import { AccentPicker, FONT_NAMES } from "./settings";

const THEMES: Theme[] = ["system", "light", "dark"];
const LAYOUTS: AppLayout[] = ["classic", "panels"];
const UI_STYLES: UiStyle[] = ["standard", "glass"];
const FONT_ROWS: Font[][] = [FONTS.slice(0, 2), FONTS.slice(2)];

type Scheme = "light" | "dark";
/** The surfaces of the drawn previews, which show a theme whichever one the app is in. */
const SURFACES: Record<Scheme, { page: string; panel: string; mark: string; glassPage: string; glassPanel: string }> = {
  light: {
    page: "oklch(0.955 0.002 286)",
    panel: "oklch(1 0 0)",
    mark: "oklch(0.84 0.004 286)",
    glassPage: "linear-gradient(120deg, oklch(0.86 0.06 290), oklch(0.9 0.05 10))",
    glassPanel: "oklch(1 0 0 / 55%)",
  },
  dark: {
    page: "oklch(0.13 0.005 286)",
    panel: "oklch(0.23 0.007 286)",
    mark: "oklch(0.4 0.008 286)",
    glassPage: "linear-gradient(120deg, oklch(0.36 0.09 290), oklch(0.34 0.08 10))",
    glassPanel: "oklch(1 0 0 / 14%)",
  },
};

/** Kanso's window in small: its menu, its albums and the player bar. */
function MiniApp(props: { layout: AppLayout; scheme: Scheme; glass?: boolean; tall?: boolean }) {
  const colors = () => SURFACES[props.scheme];
  const page = () => (props.glass ? { backgroundImage: colors().glassPage } : { backgroundColor: colors().page });
  const panel = () => ({ backgroundColor: props.glass ? colors().glassPanel : colors().panel });
  const mark = () => ({ backgroundColor: colors().mark });
  const albumRow = () => (
    <View class="flex-row gap-1">
      <View class={`flex-1 rounded-sm ${props.tall ? "h-8" : "h-5"}`} style={mark()} />
      <View class={`flex-1 rounded-sm ${props.tall ? "h-8" : "h-5"}`} style={mark()} />
      <View class={`flex-1 rounded-sm ${props.tall ? "h-8" : "h-5"}`} style={mark()} />
    </View>
  );
  const albums = () => (
    <View class="gap-1">
      {albumRow()}
      <If when={props.tall}>{albumRow()}</If>
    </View>
  );
  const progress = () => (
    <View class="h-1 rounded-full" style={mark()}>
      <View class="h-1 w-1/2 rounded-full bg-primary" />
    </View>
  );
  return (
    <View class="min-w-0 flex-1" style={page()}>
      <If
        when={props.layout === "panels"}
        else={
          <>
            <View class="min-h-0 flex-1 flex-row">
              <View class="w-1/4 gap-1 p-1" style={panel()}>
                <View class="h-1 rounded-full" style={mark()} />
                <View class="h-1 rounded-full" style={mark()} />
                <View class="h-1 rounded-full" style={mark()} />
              </View>
              <View class="min-w-0 flex-1 p-2">{albums()}</View>
            </View>
            <View class="px-2 py-1" style={panel()}>{progress()}</View>
          </>
        }
      >
        <View class="min-h-0 flex-1 flex-row gap-1 p-1">
          <View class="w-2 items-center gap-1 pt-1">
            <View class="size-1 rounded-full" style={mark()} />
            <View class="size-1 rounded-full" style={mark()} />
            <View class="size-1 rounded-full" style={mark()} />
          </View>
          <View class="min-w-0 flex-1 justify-between rounded-md p-1" style={panel()}>
            {albums()}
            <View class="rounded-full px-1 py-1" style={page()}>{progress()}</View>
          </View>
        </View>
      </If>
    </View>
  );
}

/** One choice of a step: a picture or a sample over its name, with a check mark when it is the chosen one. */
function Option(props: { testID: string; label: string; selected: boolean; onPress: () => void; children?: JSX.Element }) {
  return (
    <Button
      testID={props.testID}
      selected={props.selected}
      accessibilityLabel={props.label}
      class={`min-w-0 flex-1 gap-2 rounded-xl border p-2 ${
        props.selected ? "border-primary bg-primary/10" : "border-border hover:bg-muted active:bg-muted"
      }`}
      onPress={() => props.onPress()}
    >
      {props.children}
      <View class="min-h-5 flex-row items-center justify-center gap-1">
        <If when={props.selected}>
          <Icon name="Check" size={14} color="primary" />
        </If>
        <Text class={`shrink text-center text-sm ${props.selected ? "font-medium text-foreground" : "text-muted-foreground"}`}>
          {props.label}
        </Text>
      </View>
    </Button>
  );
}

/** The frame the drawn previews sit in; its corners follow the option's, less the padding. */
function Picture(props: { tall?: boolean; children?: JSX.Element }) {
  return (
    <View class={`w-full flex-row overflow-hidden rounded-sm border border-border ${props.tall ? "h-32" : "h-16"}`}>{props.children}</View>
  );
}

function ColorStep() {
  // Phones have only one layout, so the pictures show the plain one there.
  const layout = () => (wideLayout() ? appLayout() : "classic");
  return (
    <View class="gap-6">
      <View class="flex-row gap-2" role="group" accessibilityLabel={t("settings.theme")}>
        <Each of={THEMES}>
          {(value) => (
            <Option
              testID={`welcome-theme-${value()}`}
              label={t(`settings.theme.${value()}`)}
              selected={theme() === value()}
              onPress={() => theme.set(value())}
            >
              <Picture>
                <If when={value() !== "dark"}>
                  <MiniApp layout={layout()} scheme="light" />
                </If>
                <If when={value() !== "light"}>
                  <MiniApp layout={layout()} scheme="dark" />
                </If>
              </Picture>
            </Option>
          )}
        </Each>
      </View>
      <View class="gap-3" role="group" accessibilityLabel={t("settings.accent")}>
        <Text class="text-sm text-muted-foreground">{t("settings.accent")}</Text>
        <AccentPicker />
      </View>
    </View>
  );
}

function LayoutStep() {
  return (
    <View class="flex-row gap-3" role="group" accessibilityLabel={t("settings.appLayout")}>
      <Each of={LAYOUTS}>
        {(value) => (
          <Option
            testID={`welcome-layout-${value()}`}
            label={t(`settings.appLayout.${value()}`)}
            selected={appLayout() === value()}
            onPress={() => appLayout.set(value())}
          >
            <Picture tall>
              <MiniApp layout={value()} tall scheme={isDark() ? "dark" : "light"} glass={isGlass()} />
            </Picture>
          </Option>
        )}
      </Each>
    </View>
  );
}

function StyleStep() {
  const layout = () => (wideLayout() ? appLayout() : "classic");
  return (
    <View class="flex-row gap-3" role="group" accessibilityLabel={t("settings.uiStyle")}>
      <Each of={UI_STYLES}>
        {(value) => (
          <Option
            testID={`welcome-style-${value()}`}
            label={t(`settings.uiStyle.${value()}`)}
            selected={uiStyle() === value()}
            onPress={() => uiStyle.set(value())}
          >
            <Picture tall>
              <MiniApp layout={layout()} tall scheme={isDark() ? "dark" : "light"} glass={value() === "glass"} />
            </Picture>
          </Option>
        )}
      </Each>
    </View>
  );
}

function FontStep() {
  // Each name is set in its own font, so the fonts load once this step shows.
  const families = signal<Partial<Record<Font, string>>>({});
  for (const value of FONTS) {
    void loadFont(value).then((family) => {
      if (family) families.update((all) => ({ ...all, [value]: family }));
    });
  }
  return (
    <View class="gap-2" role="group" accessibilityLabel={t("settings.font")}>
      <Each of={FONT_ROWS}>
        {(row) => (
          <View class="flex-row gap-2">
            <Each of={row()}>
              {(value) => (
                <Option
                  testID={`welcome-font-${value()}`}
                  label={value() === "system" ? t("settings.font.system") : FONT_NAMES[value() as Exclude<Font, "system">]}
                  selected={font() === value()}
                  onPress={() => font.set(value())}
                >
                  <View class="h-10 items-center justify-center">
                    <Text class="text-2xl text-foreground" style={{ fontFamily: families()[value()] }}>Aa กข</Text>
                  </View>
                </Option>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

const STEPS = {
  color: { title: "welcome.title", hint: "welcome.subtitle", Content: ColorStep },
  layout: { title: "settings.appLayout", hint: "settings.appLayoutHint", Content: LayoutStep },
  style: { title: "settings.uiStyle", hint: "settings.uiStyleHint", Content: StyleStep },
  font: { title: "settings.font", hint: "settings.fontHint", Content: FontStep },
} as const;
type StepId = keyof typeof STEPS;

/** Asks for the basic display settings once, a step at a time, after the first server connects. Each choice applies at once. */
export function WelcomeDialog() {
  const current = signal<StepId>("color");
  /** 1 going forward, -1 going back: the side the next step comes in from. */
  const direction = signal(1);
  const steps = computed(() =>
    (Object.keys(STEPS) as StepId[]).filter((id) => (id !== "layout" || wideLayout()) && (id !== "style" || glassSupported())),
  );
  // Narrowing the window takes the layout step away, also while it shows.
  const index = () => Math.max(0, steps().indexOf(current()));
  const step = () => steps()[index()]!;
  const last = () => index() === steps().length - 1;
  const done = () => welcome.set("done");
  let content: { scrollTo(to: { y: number; animated: boolean }): void } | undefined;
  effect(() => {
    step();
    content?.scrollTo({ y: 0, animated: false });
  });

  function go(by: 1 | -1) {
    const next = steps()[index() + by];
    if (!next) return done();
    direction.set(by);
    current.set(next);
  }

  return (
    <PopupDialog
      open={welcome() === "pending"}
      label={t("welcome.title")}
      onClose={done}
      class={`max-h-full max-w-lg overflow-hidden rounded-2xl border border-border ${isGlass() ? "" : "bg-popover"}`}
      style={glassPopoverStyle()}
    >
      <Scroll
        testID="welcome"
        ref={(node: NonNullable<typeof content>) => (content = node)}
        class="min-h-0 shrink"
        contentClass="px-6 pt-6 pb-4"
      >
        <Animate
          motion={enterFrom({ x: direction() * 12, duration: 300 })}
          replayOn={step}
          // As tall as the tallest step, so the buttons stay where they are.
          class="min-h-76 gap-6"
        >
          <View class="gap-1">
            <Text testID="welcome-title" role="header" class="text-xl font-medium text-popover-foreground">{t(STEPS[step()].title)}</Text>
            <Text class="text-sm text-muted-foreground">{t(STEPS[step()].hint)}</Text>
          </View>
          <Each of={[step()]}>
            {(id) => {
              const Content = STEPS[id()].Content;
              return <Content />;
            }}
          </Each>
        </Animate>
      </Scroll>
      <View class="shrink-0 flex-row items-center gap-3 border-t border-border px-6 py-4">
        <Text testID="welcome-count" class="flex-1 text-sm text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
          {`${index() + 1} / ${steps().length}`}
        </Text>
        <Button
          testID={index() === 0 ? "welcome-skip" : "welcome-back"}
          class="h-10 items-center justify-center rounded-(--radius) px-4 hover:bg-muted active:bg-muted"
          onPress={() => (index() === 0 ? done() : go(-1))}
        >
          <Text class="text-sm text-muted-foreground">{t(index() === 0 ? "welcome.skip" : "action.back")}</Text>
        </Button>
        <Button
          testID={last() ? "welcome-done" : "welcome-next"}
          class="h-10 items-center justify-center rounded-(--radius) bg-primary px-5 active:bg-primary/90"
          onPress={() => go(1)}
        >
          <Text class="text-sm font-medium text-primary-foreground">{t(last() ? "welcome.done" : "welcome.next")}</Text>
        </Button>
      </View>
    </PopupDialog>
  );
}
