import { platform, Scroll, Text, View } from "nsh";
import { wideLayout } from "../lib/layout";
import { Select } from "nsh/base";
import { Icon } from "../components/icon";
import { KansoMark } from "../components/kanso-mark";
import { Animate, enterFrom } from "../components/motion";
import { ServerForm } from "../components/server-form";
import { locale, LOCALE_OPTIONS, setLocale, t } from "../i18n";
import { glassMenuMacos, glassMenuStyle, glassMenuWindows, glassPanelStyle, isDark, isGlass, pageBgClass } from "../lib/glass";
import { sheetBottomClass } from "../lib/system-bars";
import { ACCENT_HUES, accent, isMonoAccent } from "../state/settings";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";

function Glow(props: {
  place: { top?: `${number}%`; bottom?: `${number}%`; left?: `${number}%`; right?: `${number}%` };
  hueShift: number;
}) {
  const color = () => {
    const hue = (ACCENT_HUES[accent()] + props.hueShift + 360) % 360;
    const c = isMonoAccent() ? 0 : 1;
    return isDark() ? `oklch(0.42 ${0.13 * c} ${hue} / 55%)` : `oklch(0.84 ${0.12 * c} ${hue} / 65%)`;
  };
  return (
    <View
      class="absolute h-[75%] w-[75%]"
      style={{
        ...props.place,
        pointerEvents: "none",
        backgroundImage: `radial-gradient(circle at 50% 50%, ${color()}, transparent 50%)`,
      }}
    />
  );
}

/** Soft accent-tinted glows behind the card. */
function SetupBackdrop() {
  return (
    <View testID="setup-backdrop" class="absolute inset-0 overflow-hidden" style={{ pointerEvents: "none" }}>
      <Glow place={{ top: "-25%", left: "-20%" }} hueShift={0} />
      <Glow place={{ top: "15%", right: "-30%" }} hueShift={70} />
      <Glow place={{ bottom: "-30%", left: "10%" }} hueShift={-60} />
    </View>
  );
}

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

export function SetupPage() {
  const servers = useServers();
  // Phones get the card edge to edge; wider windows float it in the middle.
  const compact = () => !wideLayout();
  const surface = () => (isGlass() ? "" : "bg-card/90");
  const cardClass = () =>
    compact()
      ? `grow w-full gap-6 px-5 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)] ${surface()}`
      : `w-full max-w-md gap-6 rounded-3xl border border-border/70 p-8 shadow-2xl ${surface()}`;
  const cardStyle = () =>
    glassPanelStyle() ??
    (platform.os === "linux" ? undefined : { backdropFilter: "blur(24px) saturate(160%)" });

  return (
    <View class={`relative flex-1 overflow-hidden ${pageBgClass()}`}>
      <SetupBackdrop />
      <Scroll
        class="flex-1"
        contentClass={compact() ? "grow" : "grow items-center justify-center px-6 py-10"}
      >
        <Animate testID="setup-card" motion={enterFrom({ y: 18, scale: 0.98, duration: 420 })} class={cardClass()} style={cardStyle()}>
          <View class="flex-row items-center justify-between gap-3">
            <KansoMark size={40} accessibilityLabel={t("app.name")} />
            <LanguageSelect />
          </View>
          <View class="gap-2">
            <Text class="text-2xl font-semibold text-foreground">{t("setup.title")}</Text>
            <Text class="text-sm text-muted-foreground">{t("setup.subtitle")}</Text>
            <If when={servers.servers().length === 0}>
              <Text class="text-sm text-muted-foreground">{t("setup.firstRunHint")}</Text>
            </If>
          </View>
          <ServerForm
            submitLabel={t("action.connect")}
            onSubmit={async (input) => {
              const server = await servers.addServer(input);
              toast(t("toast.connected", { name: server.name }), undefined, "success");
            }}
          />
        </Animate>
      </Scroll>
    </View>
  );
}
