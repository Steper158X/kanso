import { DiscordPresence, Folders, type DriveSpace } from "kanso-native";
import { formatBytes } from "../lib/format";
import { appVersion, checkForUpdates, checkForUpdatesQuietly } from "../lib/updates";
import { computed, effect, Scroll, signal, Text, View, windowSize, type JSX, type ScrollRef } from "nsh";
import { wideLayout } from "../lib/layout";
import { Dialog, Input, Select } from "nsh/base";
import { Button } from "../components/button";
import { Check, RangeSlider, Toggle } from "../components/controls";
import { EqualizerPanel } from "../components/equalizer";
import { Dropdown } from "../components/dropdown";
import { Icon, type IconName } from "../components/icon";
import { ServerForm } from "../components/server-form";
import { locale, LOCALE_OPTIONS, setLocale, t, type MessageKey } from "../i18n";
import { glassBarStyle, glassMenuMacos, glassMenuStyle, glassMenuWindows, glassPanelStyle, glassPopoverStyle, isDark, isGlass } from "../lib/glass";
import { subsonicErrorKey } from "../lib/subsonic";
import { sheetBottomClass } from "../lib/system-bars";
import type { ServerConfig } from "../lib/types";
import { useCoverCache } from "../state/cover-cache";
import { useDownloads } from "../state/downloads";
import { equalizerInfo } from "../state/equalizer";
import { useServers } from "../state/servers";
import {
  ACCENT_HUES,
  DEFAULT_GLASS_BLUR,
  DEFAULT_GLASS_BRIGHTNESS,
  DEFAULT_GLASS_BRIGHTNESS_LIGHT,
  MAX_GLASS_BLUR,
  accent,
  appLayout,
  downloadFormat,
  downloadOnStar,
  font,
  FONTS,
  glassBlur,
  glassBrightness,
  glassBrightnessLight,
  glassSupported,
  maxBitRate,
  panelsLayout,
  playerLayout,
  preferLocal,
  lrclibLyrics,
  neteaseLyrics,
  phoneticLyrics,
  lyricsBlur,
  lyricsMode,
  LYRICS_MODES,
  bigCoverTitle,
  nowPlayingStyle,
  lyricsBlurSmooth,
  sideLyrics,
  scrobble,
  queueSync,
  discordCover,
  discordPresence,
  autoUpdate,
  updateChannel,
  downloadDir,
  coverCacheEnabled,
  coverCacheMaxDays,
  coverCacheMaxMb,
  COVER_CACHE_DAYS,
  COVER_CACHE_SIZES_MB,
  setPlayerLayout,
  streamFormat,
  theme,
  uiStyle,
  type Accent,
  type AppLayout,
  type Font,
  type LyricsBlur,
  type LyricsMode,
  type NowPlayingStyle,
  type PlayerLayout,
  type StreamFormat,
  type Theme,
  type UiStyle,
  type UpdateChannel,
} from "../state/settings";
import { closeSettings, openSettings, settingsOpen, settingsSection, type SettingsSection } from "../state/settings-dialog";
import { toast } from "../state/toasts";
import { belowTitleBar, centerBelowTitleBar, PopupDialog, TitleBarGap } from "../components/title-bar";

export const FONT_NAMES: Record<Exclude<Font, "system">, string> = { sarabun: "Sarabun", inter: "Inter", prompt: "Prompt" };
const BITRATES = [0, 320, 256, 192, 128, 96];
const FORMATS: StreamFormat[] = ["raw", "mp3", "aac", "opus", "flac"];

function Group(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-1 pt-4">
      <Text class="px-4 pb-1 text-xs font-semibold uppercase text-muted-foreground">{props.title}</Text>
      <View
        class={`mx-3 rounded-xl border border-border px-1 ${isGlass() ? "" : "bg-card"}`}
        style={glassPanelStyle()}
      >
        {props.children}
      </View>
    </View>
  );
}

function SliderRow(props: {
  testID: string;
  label: string;
  hint: string;
  value: number;
  max: number;
  defaultValue: number;
  onChange: (value: number, save?: boolean) => void;
}) {
  return (
    <Row label={props.label} hint={props.hint}>
      <View class="w-48 flex-row items-center gap-2">
        <RangeSlider
          testID={props.testID}
          accessibilityLabel={props.label}
          class="flex-1"
          min={0}
          max={props.max}
          step={1}
          value={props.value}
          onChange={(value) => props.onChange(value, false)}
          onChangeEnd={(value) => props.onChange(value)}
        />
        <Text class="w-7 text-right text-xs text-muted-foreground">{props.value}</Text>
        <Button
          testID={`${props.testID}-reset`}
          disabled={props.value === props.defaultValue}
          class="rounded-(--radius) px-1.5 py-1 hover:bg-muted active:bg-muted disabled:opacity-40"
          onPress={() => props.onChange(props.defaultValue)}
        >
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.reset")}</Text>
        </Button>
      </View>
    </Row>
  );
}

function Row(props: { label: string; hint?: string; children?: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-3 px-3 py-3">
      <View class="flex-1 gap-0.5">
        <Text class="text-foreground">{props.label}</Text>
        <If when={props.hint}>
          <Text class="text-xs text-muted-foreground">{props.hint}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

export function Choice<T extends string | number>(props: {
  testID?: string;
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const label = () => props.options.find((option) => option.value === props.value)?.label ?? String(props.value);
  return (
    <Select
      class="cursor-pointer"
      accessibilityLabel={props.label}
      value={String(props.value)}
      items={props.options.map((option) => ({ value: String(option.value), title: option.label }))}
      align="end"
      offset={4}
      popupClass={`min-w-48 rounded-(--radius) border border-border bg-popover p-1 shadow-lg ${sheetBottomClass}`}
      popupStyle={glassMenuStyle()}
      popupWindows={glassMenuWindows()}
      popupMacos={glassMenuMacos()}
      listClass="gap-0.5"
      itemClass="group cursor-pointer rounded-md px-3 py-2.5 focus:bg-accent selected:bg-primary/15"
      renderItem={(item) => (
        <Text
          testID={props.testID ? `${props.testID}-option-${item.value}` : undefined}
          class="line-clamp-1 text-sm text-popover-foreground group-selected:text-primary group-selected:font-medium"
        >
          {item.title}
        </Text>
      )}
      onChange={({ value }) => {
        const picked = props.options.find((option) => String(option.value) === value);
        if (picked) props.onChange(picked.value);
      }}
      trigger={
        <View
          testID={props.testID}
          class={`w-40 cursor-pointer flex-row items-center gap-2 rounded-(--radius) border border-input px-3 py-2 hover:bg-muted focus:border-ring active:bg-muted ${isGlass() ? "bg-muted" : "bg-background"}`}
        >
          <Text class="min-w-0 flex-1 line-clamp-1 text-sm text-foreground">{label()}</Text>
          <Icon name="ChevronDown" size={14} color="muted-foreground" />
        </View>
      }
    />
  );
}

const FULL_SCREEN_PANEL = "w-full flex-1 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]";

function TitleBarSpace(props: { height?: number }) {
  return <View class="w-full shrink-0" style={{ height: props.height ?? 0 }} desktop={{ windowDrag: true }} />;
}

function ServersGroup(props: { titleBarHeight?: number }) {
  const fullScreen = () => windowSize().width < 620 || windowSize().height < 700;
  const servers = useServers();
  /** The server being edited, `"new"` while adding one, or `null`. */
  const editing = signal<ServerConfig | "new" | null>(null);
  const deleting = signal<ServerConfig | null>(null);
  const removing = signal(false);
  const editTarget = () => {
    const value = editing();
    return value && value !== "new" ? value : null;
  };
  const asking = signal<ServerConfig | null>(null);
  const password = signal("");
  const remember = signal(true);
  const error = signal("");

  async function switchTo(server: ServerConfig) {
    try {
      const result = await servers.connect(server.id);
      if (result === "need-password") {
        password.set("");
        error.set("");
        asking.set(server);
      } else toast(t("toast.connected", { name: server.name }), undefined, "success");
    } catch (e) {
      toast(t(subsonicErrorKey(e) as MessageKey), undefined, "error");
    }
  }

  async function submitPassword() {
    const server = asking();
    if (!server || !password()) return;
    try {
      await servers.connectWithPassword(server.id, password(), remember());
      asking.set(null);
      toast(t("toast.connected", { name: server.name }), undefined, "success");
    } catch (e) {
      error.set(t(subsonicErrorKey(e) as MessageKey));
    }
  }

  async function confirmDelete() {
    const server = deleting();
    if (!server || removing()) return;
    removing.set(true);
    const wasActive = server.id === servers.activeId();
    try {
      await servers.removeServer(server.id);
      deleting.set(null);
      toast(t("toast.deleted"), undefined, "success");
      if (!wasActive) return;
      // Keep listening on another saved server when one can connect without asking.
      const fallback = servers.servers().find((item) => servers.passwords()[item.id]);
      if (fallback) await switchTo(fallback);
      else closeSettings();
    } catch (e) {
      toast(t(subsonicErrorKey(e) as MessageKey), undefined, "error");
    } finally {
      removing.set(false);
    }
  }

  return (
    <View class="gap-3">
      <Group title={t("settings.servers")}>
        <Each of={servers.servers()}>
          {(server) => (
            <Row label={server().name} hint={`${server().username} · ${server().url}`}>
              <If
                when={server().id === servers.activeId()}
                else={
                  <Button
                    testID={`server-switch-${server().id}`}
                    busy={servers.connectingId() === server().id}
                    class="rounded-(--radius) border border-input px-3 py-1.5 active:bg-muted"
                    onPress={() => void switchTo(server())}
                  >
                    <Text class="text-sm text-foreground">{t("servers.switch")}</Text>
                  </Button>
                }
              >
                <Text class="text-sm text-primary">{t("servers.active")}</Text>
              </If>
              <Dropdown
                testID={`server-menu-${server().id}`}
                accessibilityLabel={`${t("action.more")} ${server().name}`}
                class="rounded-(--radius) p-2 hover:bg-muted active:bg-muted"
                entries={[
                  { id: "edit", label: t("action.edit"), icon: "Pencil" },
                  "separator",
                  { id: "delete", label: t("action.delete"), icon: "Trash2", destructive: true },
                ]}
                onSelect={(id) => (id === "edit" ? editing.set(server()) : deleting.set(server()))}
              >
                <Icon name="EllipsisVertical" size={18} color="muted-foreground" />
              </Dropdown>
            </Row>
          )}
        </Each>
      </Group>

      <View
        testID="server-add-card"
        class={`mx-3 rounded-xl border border-border p-1 ${isGlass() ? "" : "bg-card"}`}
        style={glassPanelStyle()}
      >
        <Button testID="server-add" class="flex-row items-center gap-2 rounded-(--radius) px-3 py-3 hover:bg-muted active:bg-muted" onPress={() => editing.set("new")}>
          <Icon name="Plus" size={18} color="primary" />
          <Text class="text-primary">{t("servers.add")}</Text>
        </Button>
      </View>

      <Dialog
        open={editing() !== null}
        animation="fade"
        accessibilityLabel={editTarget() ? t("setup.editServer") : t("servers.add")}
        closeOnBackdropPress={false}
        onOpenChange={({ open }) => {
          if (!open) editing.set(null);
        }}
        class="size-full items-center justify-center"
        style={fullScreen() ? undefined : centerBelowTitleBar()}
      >
        <If when={fullScreen()} else={<><TitleBarGap /><View class="bg-black/60" style={belowTitleBar()} /></>}>
          <TitleBarSpace height={props.titleBarHeight} />
        </If>
        <View
          testID="server-add-dialog"
          class={`overflow-hidden ${isGlass() ? "" : "bg-background"} ${fullScreen() ? FULL_SCREEN_PANEL : "h-[92%] max-h-[610px] w-[94%] max-w-[560px] rounded-xl border border-border"}`}
          style={glassPopoverStyle()}
        >
          <View
            class={`shrink-0 flex-row items-start gap-3 border-b border-border px-4 py-4 ${isGlass() ? "" : "bg-popover"}`}
            style={glassBarStyle()}
          >
            <View class="size-10 shrink-0 items-center justify-center rounded-(--radius) bg-primary/10">
              <Icon name="Server" size={20} color="primary" />
            </View>
            <View class="min-w-0 flex-1 gap-1">
              <Text class="text-lg font-semibold text-popover-foreground">
                {editTarget() ? t("setup.editServer") : t("servers.add")}
              </Text>
              <Text class="text-xs text-muted-foreground">{editTarget()?.name ?? t("setup.subtitle")}</Text>
            </View>
            <Button
              testID="server-add-close"
              accessibilityLabel={t("action.close")}
              class="shrink-0 rounded-(--radius) p-2 hover:bg-muted active:bg-muted"
              onPress={() => editing.set(null)}
            >
              <Icon name="X" size={18} color="muted-foreground" />
            </Button>
          </View>
          <If when={editing() === "new"}>
            <ServerForm
              variant="dialog"
              submitLabel={t("action.connect")}
              onCancel={() => editing.set(null)}
              onSubmit={async (input) => {
                const server = await servers.addServer(input);
                editing.set(null);
                toast(t("toast.connected", { name: server.name }), undefined, "success");
              }}
            />
          </If>
          <Each of={editTarget() ? [editTarget()!] : []}>
            {(target) => (
              <ServerForm
                variant="dialog"
                initial={target()}
                initialPassword={servers.passwords()[target().id] ?? ""}
                onCancel={() => editing.set(null)}
                onSubmit={async (input) => {
                  await servers.updateServer(target().id, input);
                  editing.set(null);
                  toast(t("toast.saved"), undefined, "success");
                }}
              />
            )}
          </Each>
        </View>
      </Dialog>

      <PopupDialog
        testID="server-delete-dialog"
        role="alertdialog"
        open={Boolean(deleting())}
        label={t("servers.deleteTitle")}
        onClose={() => deleting.set(null)}
        class={`max-w-md gap-3 rounded-xl border border-border p-5 ${isGlass() ? "" : "bg-popover"}`}
        style={glassPopoverStyle()}
      >
        <Text class="text-lg font-semibold text-popover-foreground">{t("servers.deleteTitle")}</Text>
        <Text class="text-sm text-muted-foreground">
          {t("servers.deleteDesc", { name: deleting()?.name ?? "" })}
        </Text>
        <View class="flex-row justify-end gap-2 pt-2">
          <Button class="rounded-(--radius) px-4 py-2 hover:bg-muted active:bg-muted" onPress={() => deleting.set(null)}>
            <Text class="text-foreground">{t("action.cancel")}</Text>
          </Button>
          <Button
            testID="server-delete-confirm"
            busy={removing()}
            class="rounded-(--radius) bg-destructive px-4 py-2"
            onPress={() => void confirmDelete()}
          >
            <Text class="text-white">{t("action.delete")}</Text>
          </Button>
        </View>
      </PopupDialog>

      <PopupDialog
        open={Boolean(asking())}
        label={t("servers.passwordTitle", { name: asking()?.name ?? "" })}
        onClose={() => asking.set(null)}
        class={`max-w-md gap-3 rounded-xl border border-border p-5 ${isGlass() ? "" : "bg-popover"}`}
        style={glassPopoverStyle()}
      >
        <Text class="text-lg font-semibold text-popover-foreground">
          {t("servers.passwordTitle", { name: asking()?.name ?? "" })}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {t("servers.passwordDesc", { username: asking()?.username ?? "" })}
        </Text>
        <Input
          value={password()}
          masked
          class="rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground"
          onChange={({ value }) => password.set(value)}
          onSubmit={() => void submitPassword()}
        />
        <View class="flex-row items-center gap-3">
          <Check checked={remember()} accessibilityLabel={t("servers.remember")} onChange={(checked) => remember.set(checked)} />
          <Text class="text-foreground">{t("servers.remember")}</Text>
        </View>
        <If when={error()}>
          <Text class="text-sm text-destructive">{error()}</Text>
        </If>
        <Button class="rounded-(--radius) bg-primary px-4 py-2" onPress={() => void submitPassword()}>
          <Text class="text-center text-primary-foreground">{t("action.connect")}</Text>
        </Button>
      </PopupDialog>
    </View>
  );
}

/** The accent colors as round swatches. */
export function AccentPicker() {
  return (
    <View class="flex-row flex-wrap gap-3">
      <Each of={Object.keys(ACCENT_HUES) as Accent[]}>
        {(value) => (
          <Button
            testID={`accent-${value()}`}
            selected={accent() === value()}
            accessibilityLabel={t(`settings.accent.${value()}` as MessageKey)}
            class={`size-8 rounded-full border-2 ${accent() === value() ? "border-foreground" : value() === "mono" ? "border-border" : "border-transparent"}`}
            style={
              value() === "mono"
                ? { backgroundImage: "linear-gradient(135deg, oklch(1 0 0) 50%, oklch(0.16 0.006 286) 50%)" }
                : { backgroundColor: `oklch(0.62 0.19 ${ACCENT_HUES[value()]})` }
            }
            onPress={() => accent.set(value())}
          />
        )}
      </Each>
    </View>
  );
}

function AppearanceGroup() {
  const brightness = () => (isDark() ? glassBrightness() : glassBrightnessLight());
  const defaultBrightness = () => (isDark() ? DEFAULT_GLASS_BRIGHTNESS : DEFAULT_GLASS_BRIGHTNESS_LIGHT);
  const setBrightness = (value: number, save?: boolean) => {
    if (isDark()) glassBrightness.set(value, save);
    else glassBrightnessLight.set(value, save);
  };

  return (
    <View>
      <Group title={t("settings.appearance")}>
        <Row label={t("settings.theme")}>
          <Choice<Theme>
            testID="settings-theme"
            label={t("settings.theme")}
            value={theme()}
            onChange={(value) => theme.set(value)}
            options={[
              { value: "system", label: t("settings.theme.system") },
              { value: "light", label: t("settings.theme.light") },
              { value: "dark", label: t("settings.theme.dark") },
            ]}
          />
        </Row>
        <If when={glassSupported()}>
          <Row label={t("settings.uiStyle")} hint={t("settings.uiStyleHint")}>
            <Choice<UiStyle>
              testID="settings-ui-style"
              label={t("settings.uiStyle")}
              value={uiStyle()}
              onChange={(value) => uiStyle.set(value)}
              options={[
                { value: "standard", label: t("settings.uiStyle.standard") },
                { value: "glass", label: t("settings.uiStyle.glass") },
              ]}
            />
          </Row>
        </If>
        <View class="gap-2 py-3">
          <Text class="px-3 text-foreground">{t("settings.accent")}</Text>
          <View class="px-3">
            <AccentPicker />
          </View>
        </View>
        <Row label={t("settings.font")} hint={t("settings.fontHint")}>
          <Choice
            testID="settings-font"
            label={t("settings.font")}
            value={font()}
            options={FONTS.map((value) => ({
              value,
              label: value === "system" ? t("settings.font.system") : FONT_NAMES[value],
            }))}
            onChange={(value) => font.set(value)}
          />
        </Row>
        <Row label={t("settings.language")}>
          <Choice
            testID="settings-language"
            label={t("settings.language")}
            value={locale()}
            options={LOCALE_OPTIONS}
            onChange={(value) => void setLocale(value)}
          />
        </Row>
      </Group>

      <If when={isGlass()}>
        <Group title={t("settings.uiStyle.glass")}>
          <SliderRow
            testID="settings-glass-brightness"
            label={t("settings.glassBrightness")}
            hint={t(isDark() ? "settings.glassBrightnessHint" : "settings.glassBrightnessHintLight")}
            value={brightness()}
            max={100}
            defaultValue={defaultBrightness()}
            onChange={setBrightness}
          />
          <SliderRow
            testID="settings-glass-blur"
            label={t("settings.glassBlur")}
            hint={t("settings.glassBlurHint")}
            value={glassBlur()}
            max={MAX_GLASS_BLUR}
            defaultValue={DEFAULT_GLASS_BLUR}
            onChange={(value, save) => glassBlur.set(value, save)}
          />
        </Group>
      </If>

      <If when={wideLayout()}>
        <Group title={t("settings.group.layout")}>
          <Row label={t("settings.appLayout")} hint={t("settings.appLayoutHint")}>
            <Choice<AppLayout>
              testID="settings-app-layout"
              label={t("settings.appLayout")}
              value={appLayout()}
              onChange={(value) => appLayout.set(value)}
              options={[
                { value: "classic", label: t("settings.appLayout.classic") },
                { value: "panels", label: t("settings.appLayout.panels") },
              ]}
            />
          </Row>
          {/* The panels layout always floats the bar inside its middle panel; the choice is kept for the classic one. */}
          <If when={!panelsLayout()}>
            <Row label={t("settings.playerLayout")} hint={t("settings.playerLayoutHint")}>
              <Choice<PlayerLayout>
                testID="settings-player-layout"
                label={t("settings.playerLayout")}
                value={playerLayout()}
                onChange={(value) => setPlayerLayout(value)}
                options={[
                  { value: "docked", label: t("settings.playerLayout.docked") },
                  { value: "floating", label: t("settings.playerLayout.floating") },
                ]}
              />
            </Row>
          </If>
          <Row label={t("settings.nowPlayingStyle")} hint={t("settings.nowPlayingStyleHint")}>
            <Choice<NowPlayingStyle>
              testID="settings-now-playing-style"
              label={t("settings.nowPlayingStyle")}
              value={nowPlayingStyle()}
              onChange={(value) => nowPlayingStyle.set(value)}
              options={[
                { value: "classic", label: t("settings.nowPlayingStyle.classic") },
                { value: "tilt", label: t("settings.nowPlayingStyle.tilt") },
                { value: "cover", label: t("settings.nowPlayingStyle.cover") },
              ]}
            />
          </Row>
          <If when={nowPlayingStyle() === "cover"}>
            <Row label={t("settings.bigCoverTitle")} hint={t("settings.bigCoverTitleHint")}>
              <Toggle
                testID="settings-big-cover-title"
                checked={bigCoverTitle()}
                accessibilityLabel={t("settings.bigCoverTitle")}
                onChange={(checked) => bigCoverTitle.set(checked)}
              />
            </Row>
          </If>
        </Group>
      </If>
    </View>
  );
}

function PlaybackGroup() {
  return (
    <Group title={t("settings.playback")}>
      <Row label={t("settings.scrobble")} hint={t("settings.scrobbleHint")}>
        <Toggle checked={scrobble()} accessibilityLabel={t("settings.scrobble")} onChange={(checked) => scrobble.set(checked)} />
      </Row>
      <Row label={t("settings.queueSync")} hint={t("settings.queueSyncHint")}>
        <Toggle
          testID="settings-queue-sync"
          checked={queueSync()}
          accessibilityLabel={t("settings.queueSync")}
          onChange={(checked) => queueSync.set(checked)}
        />
      </Row>
      <If when={DiscordPresence.supported()}>
        <Row label={t("settings.discordPresence")} hint={t("settings.discordPresenceHint")}>
          <Toggle
            testID="settings-discord"
            checked={discordPresence()}
            accessibilityLabel={t("settings.discordPresence")}
            onChange={(checked) => discordPresence.set(checked)}
          />
        </Row>
        <If when={discordPresence()}>
          <Row label={t("settings.discordCover")} hint={t("settings.discordCoverHint")}>
            <Toggle
              testID="settings-discord-cover"
              checked={discordCover()}
              accessibilityLabel={t("settings.discordCover")}
              onChange={(checked) => discordCover.set(checked)}
            />
          </Row>
        </If>
      </If>
      <Row label={t("settings.bitrate")} hint={t("settings.bitrateHint")}>
        <Choice
          label={t("settings.bitrate")}
          value={maxBitRate()}
          options={BITRATES.map((rate) => ({
            value: rate,
            label: rate ? `${rate} kbps` : t("settings.bitrateOriginal"),
          }))}
          onChange={(value) => maxBitRate.set(value)}
        />
      </Row>
      <Row label={t("settings.format")} hint={t("settings.formatHint")}>
        <Choice
          label={t("settings.format")}
          value={streamFormat()}
          options={FORMATS.map((format) => ({
            value: format,
            label: format === "raw" ? t("settings.formatRaw") : format.toUpperCase(),
          }))}
          onChange={(value) => streamFormat.set(value)}
        />
      </Row>
    </Group>
  );
}

function PlaybackSection() {
  return (
    <>
      <PlaybackGroup />
      <If when={equalizerInfo()}>
        <Group title={t("settings.equalizer")}>
          <EqualizerPanel />
        </Group>
      </If>
    </>
  );
}

/** "D:" for a Windows path, "/" elsewhere: the drive a folder is on. */
function driveOf(path: string) {
  const letter = /^([a-zA-Z]:)/.exec(path);
  return letter ? letter[1].toUpperCase() : "/";
}

/** Shows a folder in the system's file manager, or says it could not. */
async function openFolder(path: string | null) {
  if (!path || !(await Folders.open(path))) toast(t("download.openFailed"), undefined, "error");
}

/** A small square button with only an icon, beside a row's text. */
function IconButtonSmall(props: { testID: string; icon: IconName; label: string; onPress: () => void }) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      class="rounded-(--radius) p-2 hover:bg-muted active:bg-muted"
      onPress={() => props.onPress()}
    >
      <Icon name={props.icon} size={16} color="muted-foreground" />
    </Button>
  );
}

function sizeLabel(mb: number) {
  return mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`;
}

function daysLabel(days: number) {
  if (days === 0) return t("settings.coverCacheNever");
  if (days === 1) return t("settings.coverCacheOneDay");
  return t("settings.coverCacheDays", { count: days });
}

/** The disk cache of cover art: on/off, its limits, where it is, what it takes, and clearing it. */
function CacheSection() {
  const cache = useCoverCache();
  const clearing = signal(false);
  const limit = () => coverCacheMaxMb() * 1024 * 1024;
  const usedPct = () => Math.min(100, (cache.stats().bytes / limit()) * 100);
  const clear = async () => {
    clearing.set(true);
    try {
      await cache.clear();
      toast(t("settings.coverCacheCleared"), undefined, "success");
    } catch (error) {
      toast(t("settings.coverCacheClearFailed"), String(error), "error");
    } finally {
      clearing.set(false);
    }
  };
  return (
    <>
      <Group title={t("settings.cache")}>
        <Row label={t("settings.coverCacheEnabled")} hint={t("settings.coverCacheEnabledHint")}>
          <Toggle
            testID="settings-cover-cache"
            checked={coverCacheEnabled()}
            accessibilityLabel={t("settings.coverCacheEnabled")}
            onChange={(checked) => coverCacheEnabled.set(checked)}
          />
        </Row>
        <Row label={t("settings.coverCacheMaxSize")} hint={t("settings.coverCacheMaxSizeHint")}>
          <Choice
            testID="settings-cover-cache-size"
            label={t("settings.coverCacheMaxSize")}
            value={coverCacheMaxMb()}
            options={COVER_CACHE_SIZES_MB.map((mb) => ({ value: mb, label: sizeLabel(mb) }))}
            onChange={(mb) => {
              coverCacheMaxMb.set(mb);
              void cache.trim();
            }}
          />
        </Row>
        <Row label={t("settings.coverCacheMaxAge")} hint={t("settings.coverCacheMaxAgeHint")}>
          <Choice
            testID="settings-cover-cache-age"
            label={t("settings.coverCacheMaxAge")}
            value={coverCacheMaxDays()}
            options={COVER_CACHE_DAYS.map((days) => ({ value: days, label: daysLabel(days) }))}
            onChange={(days) => coverCacheMaxDays.set(days)}
          />
        </Row>
        <View class="flex-row items-center gap-3 px-3 py-3">
          <View class="flex-1 gap-0.5">
            <Text class="text-foreground">{t("settings.cacheFolder")}</Text>
            <Text testID="settings-cache-folder" class="text-xs text-muted-foreground">
              {cache.folder() ?? ""}
            </Text>
          </View>
          <If when={Folders.canPick()}>
            <IconButtonSmall
              testID="settings-cache-folder-open"
              icon="FolderOpen"
              label={t("settings.coverCacheOpenFolder")}
              onPress={() => void openFolder(cache.folder())}
            />
          </If>
        </View>
      </Group>
      <Group title={t("settings.coverCacheUsage")}>
        <View class="gap-2 px-3 py-3">
          <View class="flex-row items-center gap-3">
            <Text class="flex-1 text-foreground">{t("settings.coverCacheUsed")}</Text>
            <Text testID="settings-cache-summary" class="text-xs text-muted-foreground">
              {t("settings.coverCacheSummary", {
                count: cache.stats().files,
                size: formatBytes(cache.stats().bytes) || "0 KB",
                limit: sizeLabel(coverCacheMaxMb()),
              })}
            </Text>
          </View>
          <View class="h-2 overflow-hidden rounded-full bg-muted">
            <View class={`h-full rounded-full ${usedPct() > 90 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${usedPct()}%` }} />
          </View>
        </View>
        <View class="flex-row justify-end px-3 pb-3">
          <Button
            testID="settings-cache-clear"
            disabled={clearing() || !cache.stats().files}
            class="flex-row items-center gap-2 rounded-(--radius) border border-border px-3 py-1.5 hover:bg-muted active:bg-muted disabled:opacity-40"
            onPress={() => void clear()}
          >
            <Icon name="Trash2" size={14} color="muted-foreground" />
            <Text class="text-sm font-medium text-foreground">{t("settings.coverCacheClear")}</Text>
          </Button>
        </View>
      </Group>
    </>
  );
}

/** Where new downloads go, with a picker on the desktops. */
function DownloadFolder() {
  const downloads = useDownloads();
  const folder = () => downloads.folder() ?? "";
  const pick = async () => {
    const picked = await Folders.pick(t("settings.downloadFolder"), folder());
    if (picked) downloadDir.set(picked);
  };
  return (
    <View class="gap-2 px-3 py-3">
      <View class="flex-row items-center gap-3">
        <View class="flex-1 gap-0.5">
          <Text class="text-foreground">{t("settings.downloadFolder")}</Text>
          <Text testID="settings-download-folder" class="text-xs text-muted-foreground">
            {folder()}
          </Text>
        </View>
        <If when={Folders.canPick()}>
          <IconButtonSmall
            testID="settings-download-folder-open"
            icon="FolderOpen"
            label={t("download.openFolder")}
            onPress={() => void openFolder(folder())}
          />
          <Button
            testID="settings-download-folder-change"
            class="rounded-(--radius) bg-muted px-3 py-1.5 hover:opacity-90 active:opacity-80"
            onPress={() => void pick()}
          >
            <Text class="text-sm font-medium text-foreground">{t("settings.downloadFolderChange")}</Text>
          </Button>
        </If>
      </View>
      <If when={downloadDir()}>
        <Button
          testID="settings-download-folder-reset"
          class="self-start rounded-(--radius) px-1.5 py-1 hover:bg-muted active:bg-muted"
          onPress={() => downloadDir.set("")}
        >
          <Text class="text-xs font-medium text-primary">{t("settings.downloadFolderReset")}</Text>
        </Button>
      </If>
    </View>
  );
}

/** The space of the drive the download folder is on, and what the downloads take. */
function StorageGroup() {
  const downloads = useDownloads();
  const folder = () => downloads.folder() ?? "";
  const space = signal<DriveSpace | null>(null);
  effect(() => {
    const path = folder();
    // The space changes as songs download or go.
    void downloads.usedBytes();
    if (!path) return;
    void Folders.space(path).then((result) => {
      if (folder() === path) space.set(result);
    });
  });
  const usedPct = () => {
    const drive = space();
    return drive && drive.total > 0 ? Math.min(100, Math.max(0, ((drive.total - drive.free) / drive.total) * 100)) : 0;
  };
  return (
    <Group title={t("settings.downloadStorage")}>
      <View testID="settings-download-storage" class="gap-2 px-3 py-3">
        <View class="flex-row items-center gap-3">
          <Icon name="HardDrive" size={18} color="muted-foreground" />
          <Text class="flex-1 text-foreground">{t("settings.downloadDrive", { drive: driveOf(folder()) })}</Text>
          <If when={space()}>
            <Text testID="settings-download-free" class="text-xs text-muted-foreground">
              {t("settings.downloadDriveFree", { free: formatBytes(space()!.free) || "0 KB", total: formatBytes(space()!.total) })}
            </Text>
          </If>
        </View>
        <If when={space()}>
          <View class="h-2 overflow-hidden rounded-full bg-muted">
            <View class="h-full rounded-full bg-primary" style={{ width: `${usedPct()}%` }} />
          </View>
        </If>
      </View>
      <Row label={t("settings.downloadUsed")}>
        <Text testID="settings-download-used" class="text-sm text-muted-foreground">
          {formatBytes(downloads.usedBytes()) || "0 KB"}
        </Text>
      </Row>
    </Group>
  );
}

function DownloadsGroup() {
  return (
    <Group title={t("settings.downloads")}>
      <DownloadFolder />
      <Row label={t("settings.preferLocal")} hint={t("settings.preferLocalHint")}>
        <Toggle checked={preferLocal()} accessibilityLabel={t("settings.preferLocal")} onChange={(v) => preferLocal.set(v)} />
      </Row>
      <Row label={t("settings.downloadOnStar")} hint={t("settings.downloadOnStarHint")}>
        <Toggle checked={downloadOnStar()} accessibilityLabel={t("settings.downloadOnStar")} onChange={(v) => downloadOnStar.set(v)} />
      </Row>
      <Row label={t("settings.downloadFormat")} hint={t("settings.downloadFormatHint")}>
        <Choice
          label={t("settings.downloadFormat")}
          value={downloadFormat()}
          options={FORMATS.map((format) => ({
            value: format,
            label: format === "raw" ? t("settings.downloadFormatRaw") : format.toUpperCase(),
          }))}
          onChange={(value) => downloadFormat.set(value)}
        />
      </Row>
    </Group>
  );
}

function DownloadsSection() {
  return (
    <>
      <DownloadsGroup />
      <StorageGroup />
    </>
  );
}

function LyricsGroup() {
  return (
    <Group title={t("settings.lyrics")}>
      <Row label={t("settings.lyricsMode")} hint={t("settings.lyricsModeHint")}>
        <Choice<LyricsMode>
          testID="settings-lyrics-mode"
          label={t("settings.lyricsMode")}
          value={lyricsMode()}
          options={LYRICS_MODES.map((value) => ({
            value,
            label: t(`settings.lyricsMode.${value}`),
          }))}
          onChange={(value) => lyricsMode.set(value)}
        />
      </Row>
      <Row label={t("settings.sideLyrics")} hint={t("settings.sideLyricsHint")}>
        <Toggle
          testID="settings-side-lyrics"
          accessibilityLabel={t("settings.sideLyrics")}
          checked={sideLyrics()}
          onChange={(checked) => sideLyrics.set(checked)}
        />
      </Row>
      <Row label={t("settings.phoneticLyrics")} hint={t("settings.phoneticLyricsHint")}>
        <Toggle
          testID="settings-phonetic"
          accessibilityLabel={t("settings.phoneticLyrics")}
          checked={phoneticLyrics()}
          onChange={(checked) => phoneticLyrics.set(checked)}
        />
      </Row>
      <Row label={t("settings.lyricsBlur")} hint={t("settings.lyricsBlurHint")}>
        <Choice<LyricsBlur>
          testID="settings-lyrics-blur"
          label={t("settings.lyricsBlur")}
          value={lyricsBlur()}
          options={(["off", "soft", "strong"] as const).map((value) => ({
            value,
            label: t(`settings.lyricsBlur.${value}`),
          }))}
          onChange={(value) => lyricsBlur.set(value)}
        />
      </Row>
      <Row label={t("settings.lyricsBlurSmooth")} hint={t("settings.lyricsBlurSmoothHint")}>
        <Toggle
          testID="settings-lyrics-blur-smooth"
          accessibilityLabel={t("settings.lyricsBlurSmooth")}
          checked={lyricsBlurSmooth()}
          disabled={lyricsBlur() === "off"}
          onChange={(checked) => lyricsBlurSmooth.set(checked)}
        />
      </Row>
    </Group>
  );
}

function LyricsSourcesGroup() {
  return (
    <Group title={t("settings.lyricsSources")}>
      <Row label={t("settings.lrclibLyrics")} hint={t("settings.lrclibLyricsHint")}>
        <Toggle
          testID="settings-lrclib-lyrics"
          accessibilityLabel={t("settings.lrclibLyrics")}
          checked={lrclibLyrics()}
          onChange={(checked) => lrclibLyrics.set(checked)}
        />
      </Row>
      <Row label={t("settings.neteaseLyrics")} hint={t("settings.neteaseLyricsHint")}>
        <Toggle
          testID="settings-netease-lyrics"
          accessibilityLabel={t("settings.neteaseLyrics")}
          checked={neteaseLyrics()}
          onChange={(checked) => neteaseLyrics.set(checked)}
        />
      </Row>
    </Group>
  );
}

function LyricsSection() {
  return (
    <>
      <LyricsGroup />
      <LyricsSourcesGroup />
    </>
  );
}

function AboutGroup() {
  return (
    <>
      <Group title={t("settings.about")}>
        <Row label={t("app.name")} hint={t("settings.aboutHint")}>
          <Text testID="settings-version" class="text-sm text-muted-foreground">{appVersion()}</Text>
        </Row>
      </Group>
      <Group title={t("settings.updates")}>
        <Row label={t("settings.autoUpdate")} hint={t("settings.autoUpdateHint")}>
          <Toggle
            testID="settings-auto-update"
            checked={autoUpdate()}
            accessibilityLabel={t("settings.autoUpdate")}
            onChange={(checked) => autoUpdate.set(checked)}
          />
        </Row>
        <Row label={t("settings.updateChannel")} hint={t("settings.updateChannelHint")}>
          <Choice<UpdateChannel>
            testID="settings-update-channel"
            label={t("settings.updateChannel")}
            value={updateChannel()}
            options={(["stable", "prerelease"] as const).map((value) => ({
              value,
              label: t(`settings.updateChannel.${value}`),
            }))}
            onChange={(value) => {
              updateChannel.set(value);
              checkForUpdatesQuietly();
            }}
          />
        </Row>
        <Row label={t("settings.checkUpdate")}>
          <Button
            testID="settings-check-update"
            class="rounded-(--radius) bg-muted px-3 py-1.5 hover:opacity-90 active:opacity-80"
            onPress={() => checkForUpdates()}
          >
            <Text class="text-sm font-medium text-foreground">{t("settings.checkUpdate")}</Text>
          </Button>
        </Row>
      </Group>
    </>
  );
}

const SECTIONS = [
  { id: "appearance", icon: "Palette", Content: AppearanceGroup },
  { id: "playback", icon: "Music", Content: PlaybackSection },
  { id: "downloads", icon: "Download", Content: DownloadsSection },
  { id: "cache", icon: "HardDrive", Content: CacheSection },
  { id: "lyrics", icon: "MicVocal", Content: LyricsSection },
  { id: "servers", icon: "Server", Content: ServersGroup },
  { id: "about", icon: "Info", Content: AboutGroup },
] satisfies { id: SettingsSection; icon: IconName; Content: (props: { titleBarHeight?: number }) => JSX.Element }[];

export function SettingsDialog(props: { titleBarHeight?: number }) {
  const twoPane = () => windowSize().width >= 760;
  const fullScreen = () => windowSize().width < 900 || windowSize().height < 720;
  // A computed, not a plain function: the menu's items read it in their bindings, and
  // reading `settingsSection` there directly makes nsh report a write in an effect on open.
  const active = computed(() => (settingsOpen() ? settingsSection() ?? (twoPane() ? "appearance" : undefined) : undefined));
  const sections = () =>
    SECTIONS.filter(({ id }) => (id !== "downloads" || useDownloads().available()) && (id !== "cache" || useCoverCache().available()));
  const selectedSection = () => sections().filter(({ id }) => id === active());
  // The menu and the content's scroll view stay mounted while the dialog is open: switching sections
  // swaps only the section inside, so the panel is not rebuilt.
  const open = settingsOpen;
  const showMenu = () => open() && (twoPane() || !active());
  const showContent = () => selectedSection().length > 0;
  let content: ScrollRef | undefined;
  effect(() => {
    active();
    content?.scrollTo({ y: 0, animated: false });
  });

  return (
    <Dialog
      open={open()}
      accessibilityLabel={t("nav.settings")}
      animation="fade"
      onOpenChange={({ open }) => {
        if (!open) closeSettings();
      }}
      class="size-full items-center justify-center"
      style={fullScreen() ? undefined : centerBelowTitleBar()}
    >
      <If when={fullScreen()} else={
        <>
          <TitleBarGap />
          <View
            testID="settings-backdrop"
            class="bg-black/60"
            style={belowTitleBar()}
            focusable={false}
            onPress={closeSettings}
          />
        </>
      }>
        <TitleBarSpace height={props.titleBarHeight} />
      </If>
      <View
        testID="settings"
        class={`overflow-hidden ${isGlass() ? "" : "bg-background"} ${fullScreen() ? FULL_SCREEN_PANEL : "h-[84%] max-h-[700px] w-[94%] max-w-[1060px] rounded-xl border border-border"}`}
        style={glassPopoverStyle()}
      >
        <View
          class="flex-row items-center gap-2 border-b border-border px-4 py-2"
          style={glassBarStyle({ lighter: true })}
        >
          <If when={!twoPane() && active()}>
            <Button testID="settings-back" accessibilityLabel={t("action.back")} class="rounded-(--radius) p-2 active:bg-muted" onPress={() => openSettings()}>
              <Icon name="ChevronLeft" size={20} />
            </Button>
          </If>
          <Text class="flex-1 text-lg font-semibold text-foreground">{t("nav.settings")}</Text>
          <Button testID="settings-close" accessibilityLabel={t("action.close")} class="rounded-(--radius) p-2 hover:bg-muted active:bg-muted" onPress={closeSettings}>
            <Icon name="X" size={20} />
          </Button>
        </View>
        <View class="min-h-0 flex-1 flex-row">
          <If when={showMenu()}>
            <Scroll
              testID="settings-menu"
              class={`${isGlass() ? "" : "bg-background"} ${twoPane() ? "w-62 shrink-0 border-r border-border" : "flex-1"}`}
              contentClass="gap-0.5 px-2 py-3"
            >
              <Each of={sections()}>
                {(section) => {
                  const selected = () => active() === section().id;
                  return (
                    <Button
                      testID={`settings-section-${section().id}`}
                      selected={selected()}
                      class={`min-h-11 flex-row items-center gap-3 rounded-(--radius) px-3 py-2.5 hover:bg-muted active:bg-muted ${selected() ? "bg-sidebar-accent" : ""}`}
                      onPress={() => openSettings(section().id)}
                    >
                      <View class="size-5 shrink-0 items-center justify-center">
                        <Icon name={section().icon} size={16} color={selected() ? "primary" : "muted-foreground"} />
                      </View>
                      <Text class={`min-w-0 flex-1 text-sm ${selected() ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                        {t(`settings.${section().id}`)}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </Scroll>
          </If>
          <If when={showContent()}>
            <Scroll
              testID="settings-content"
              ref={(node: ScrollRef) => (content = node)}
              class={`min-w-0 flex-1 ${isGlass() ? "" : "bg-background"}`}
              contentClass="pb-5"
            >
              <Each of={selectedSection()}>
                {(section) => {
                  const Content = section().Content;
                  return <Content titleBarHeight={props.titleBarHeight} />;
                }}
              </Each>
            </Scroll>
          </If>
        </View>
      </View>
    </Dialog>
  );
}
