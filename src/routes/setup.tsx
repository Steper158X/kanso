import { Scroll, Text, View, windowSize } from "nsh";
import { wideLayout } from "../lib/layout";
import { Select } from "nsh/base";
import { Icon } from "../components/icon";
import { KansoMark } from "../components/kanso-mark";
import { Animate, enterFrom } from "../components/motion";
import { RecordPicture } from "../components/record";
import { ServerForm } from "../components/server-form";
import { locale, LOCALE_OPTIONS, setLocale, t } from "../i18n";
import { glassMenuMacos, glassMenuStyle, glassMenuWindows, glassPanelStyle, isGlass, pageBgClass } from "../lib/glass";
import { sheetBottomClass } from "../lib/system-bars";
import { welcome } from "../state/settings";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";

function LanguageSelect() {
  const label = () => LOCALE_OPTIONS.find((option) => option.value === locale())?.label ?? locale();
  return (
    <Select
      class="cursor-pointer"
      accessibilityLabel={t("settings.language")}
      value={locale()}
      items={LOCALE_OPTIONS.map((option) => ({ value: option.value, title: option.label }))}
      align="end"
      offset={4}
      popupClass={`min-w-44 rounded-(--radius) border border-border bg-popover p-1 shadow-lg ${sheetBottomClass}`}
      popupStyle={glassMenuStyle()}
      popupWindows={glassMenuWindows()}
      popupMacos={glassMenuMacos()}
      listClass="gap-0.5"
      itemClass="group cursor-pointer rounded-md px-3 py-2.5 focus:bg-accent selected:bg-primary/15"
      renderItem={(item) => (
        <Text
          testID={`setup-language-option-${item.value}`}
          class="line-clamp-1 text-sm text-popover-foreground group-selected:text-primary group-selected:font-medium"
        >
          {item.title}
        </Text>
      )}
      onChange={({ value }) => {
        const picked = LOCALE_OPTIONS.find((option) => option.value === value);
        if (picked) void setLocale(picked.value);
      }}
      trigger={
        <View
          testID="setup-language"
          class={`cursor-pointer flex-row items-center gap-1.5 rounded-full border border-input px-3 py-1.5 hover:bg-muted focus:border-ring active:bg-muted ${isGlass() ? "bg-muted/60" : "bg-background/70"}`}
        >
          <Icon name="Languages" size={15} color="muted-foreground" />
          <Text class="text-sm text-foreground">{label()}</Text>
          <Icon name="ChevronDown" size={14} color="muted-foreground" />
        </View>
      }
    />
  );
}

/** The left side of wide windows: what Kanso is, over a record running past the corner. */
function Cover() {
  const size = () => Math.round(Math.min(windowSize().width * 0.5, windowSize().height * 0.78));
  return (
    <View testID="setup-cover" class={`relative w-[45%] overflow-hidden border-r border-border p-10 ${isGlass() ? "" : "bg-card"}`} style={glassPanelStyle()}>
      <View class="absolute" style={{ right: -size() * 0.2, bottom: -size() * 0.24, pointerEvents: "none" }}>
        <RecordPicture size={size()} />
      </View>
      <View class="gap-5">
        <KansoMark size={36} accessibilityLabel={t("app.name")} />
        <Text class="max-w-64 text-3xl font-medium text-foreground">{t("app.tagline")}</Text>
      </View>
    </View>
  );
}

/** Connects a server, all on one screen: the form fits the smallest window, and scrolls only for a keyboard or large text. */
export function SetupPage() {
  const servers = useServers();
  const compact = () => !wideLayout();
  // Low windows and small phones have no room for the line under the title.
  const short = () => windowSize().height < 700;

  return (
    <View class={`relative flex-1 flex-row overflow-hidden ${pageBgClass()}`}>
      <If when={!compact()}>
        <Cover />
      </If>
      <Scroll
        testID="setup-scroll"
        class="min-w-0 flex-1"
        contentClass={
          compact()
            ? "grow px-5 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+0.5rem)]"
            : "grow px-10 py-4"
        }
      >
        <View class="flex-row items-center justify-between">
          <View>
            <If when={compact()}>
              <KansoMark size={28} accessibilityLabel={t("app.name")} />
            </If>
          </View>
          <LanguageSelect />
        </View>
        <View class={`grow justify-center ${short() ? "pt-1" : "py-3"}`}>
          <Animate testID="setup-card" motion={enterFrom({ y: 8, duration: 400 })} class={`w-full max-w-sm self-center ${short() ? "gap-3" : "gap-6"}`}>
            <View class="gap-1">
              <Text role="header" class={`font-medium text-foreground ${short() ? "text-lg" : "text-xl"}`}>{t("setup.title")}</Text>
              <If when={!short()}>
                <Text class="text-sm text-muted-foreground">{t("setup.subtitle")}</Text>
              </If>
            </View>
            <ServerForm
              submitLabel={t("action.connect")}
              onSubmit={async (input) => {
                const first = servers.servers().length === 0;
                const server = await servers.addServer(input);
                if (first && welcome() === "new") welcome.set("pending");
                toast(t("toast.connected", { name: server.name }), undefined, "success");
              }}
            />
          </Animate>
        </View>
      </Scroll>
    </View>
  );
}
