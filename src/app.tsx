import { computed, effect, Image, keymap, lifecycle, network, platform, signal, Text, untracked, View, type ViewRef, type JSX } from "nsh";
import { wideLayout } from "./lib/layout";
import { NavPage, NavStack } from "nsh/base";
import { Button } from "./components/button";
import { pageInsetClass, PageTitle, type OwnTitle } from "./components/common";
import { Application, currentWindow } from "nsh/desktop";
import { Icon, type IconName } from "./components/icon";
import { KansoMark } from "./components/kanso-mark";
import { LyricsView, NowPlaying, NowPlayingPane, QueueView } from "./components/now-playing";
import { PlaylistDialogs } from "./components/playlist-dialogs";
import { SongDialogs } from "./components/song-dialogs";
import { AlbumDialogs } from "./components/album-menu";
import { ArtistDialogs } from "./components/artist-menu";
import { PlayerBar, playerBarSpace } from "./components/player-bar";
import { initI18n, t, type MessageKey } from "./i18n";
import {
  glassBackdropOpacity,
  glassBackdropVeilStyle,
  glassBarStyle,
  glassCanvasStyle,
  glassPopoverStyle,
  glassSidebarStyle,
  isGlass,
  pageBgClass,
} from "./lib/glass";
import { fadeSlideStyle, presence } from "./lib/motion";
import { installRomanizers } from "./lib/romanizers";
import { checkForUpdatesLater } from "./lib/updates";
import { useNav, type Route } from "./navigation";
import { connectDiscordPresence } from "./player/discord-presence";
import { connectMediaControls } from "./player/media-session";
import { usePlayer } from "./player/store";
import { createQueueSync } from "./player/queue-sync";
import { AlbumGlow, AlbumPage, type ReportGlowCover } from "./routes/album";
import { AlbumsPage } from "./routes/albums";
import { ArtistPage } from "./routes/artist";
import { ArtistsPage } from "./routes/artists";
import { DownloadsPage } from "./routes/downloads";
import { FavoritesPage } from "./routes/favorites";
import { GenrePage, GenresPage } from "./routes/genres";
import { LibraryPage } from "./routes/library";
import { PlaylistPage } from "./routes/playlist";
import { PlaylistsPage } from "./routes/playlists";
import { RadioPage } from "./routes/radio";
import { ProfilePage } from "./routes/profile";
import { SearchPage } from "./routes/search";
import { SettingsDialog } from "./routes/settings";
import { HomePage, homeRefreshing, refreshHome } from "./routes/home";
import { SetupPage } from "./routes/setup";
import { useCoverCache } from "./state/cover-cache";
import { useDownloads } from "./state/downloads";
import { initEqualizer } from "./state/equalizer";
import { useServers } from "./state/servers";
import { coverSource } from "./components/cover";
import { initSettings, sideLyrics, sidebarCollapsed, toggleSidebar } from "./state/settings";
import { openSettings, settingsOpen } from "./state/settings-dialog";
import { toasts } from "./state/toasts";

export { integratedTitleBar } from "./lib/title-bar";
import { integratedTitleBar } from "./lib/title-bar";

const booted = signal(false);
let booting: Promise<void> | undefined;

/** Loads settings, language, saved servers and the saved queue, once. */
function boot() {
  booting ??= (async () => {
    await initSettings();
    // Not waited for: the first song to play does (`player/engine.ts`).
    void initEqualizer();
    await initI18n();
    installRomanizers();
    await useServers().init();
    await useDownloads().init();
    await useCoverCache().init();
    await usePlayer().init();
    const queueSync = createQueueSync({ player: usePlayer(), servers: useServers() });
    await queueSync.start();
    // Save the queue before the app goes, so another device continues from here.
    Application.on("quit", () => queueSync.flush());
    connectMediaControls(usePlayer());
    connectDiscordPresence(usePlayer());
    // Space plays and pauses instead of scrolling the page; typing in a search
    // field keeps it, and a button just clicked doesn't take it as a press.
    keymap.bind("space", () => usePlayer().toggle(), { when: "notEditing", overFocused: "pointer" });
    checkForUpdatesLater();
    booted.set(true);
  })();
  return booting;
}

/** Android draws the app edge to edge, so app-drawn tops keep clear of the status bar themselves. */
const ANDROID = platform.os === "android";

function PageHeader(props: { title?: string; onBack?: () => void; action?: JSX.Element; belowStatusBar?: boolean }) {
  return (
    <View
      testID="page-header"
      class={`flex-row items-center gap-2 pb-1 ${props.belowStatusBar ? "pt-[calc(env(safe-area-inset-top)+0.75rem)]" : "pt-3"} ${pageInsetClass()}`}
    >
      <If when={props.onBack}>
        {/* Pulled left so the chevron's stroke lines up with the page's content edge. */}
        <Button
          testID="nav-back"
          accessibilityLabel={t("action.back")}
          class={`rounded-full p-1.5 hover:bg-muted/70 active:bg-muted ${wide() ? "-ml-3.5" : "-ml-1"}`}
          onPress={() => props.onBack?.()}
        >
          <Icon name="ChevronLeft" size={22} />
        </Button>
      </If>
      <If when={props.title}>
        <Text class="flex-1 text-lg font-semibold text-foreground line-clamp-1">{props.title}</Text>
      </If>
      {props.action}
    </View>
  );
}

/** What sits at the right of a page's header row: home's refresh button. */
function headerAction(route: Route): JSX.Element | undefined {
  if (route.name !== "home") return undefined;
  return (
    <Button
      testID="home-refresh"
      accessibilityLabel={t("action.refresh")}
      class="ml-auto rounded-full p-1.5 hover:bg-muted/70 active:bg-muted"
      disabled={homeRefreshing()}
      onPress={() => refreshHome()}
    >
      <Icon name="RefreshCw" size={18} color="muted-foreground" class={homeRefreshing() ? "animate-spin" : undefined} />
    </Button>
  );
}

function title(route: Route): string {
  switch (route.name) {
    case "home":
      return useServers().activeServer()?.name || t("app.name");
    // Pages that show their own big name: the bar keeps only the back button.
    case "album":
    case "artist":
    case "playlist":
    case "genre":
      return "";
    case "albums":
      return route.title;
    default:
      return t(`nav.${route.name}` as MessageKey);
  }
}

/** Pages whose back bar scrolls away with their content instead of staying on top. */
const INLINE_BAR: Route["name"][] = ["album", "artist", "playlist"];

/** Pages that draw their own title row (big title with actions beside it) in place of the bar. */
const OWN_TITLE: Route["name"][] = ["artists", "genres", "playlists", "radio"];

/** Sidebar sections that keep their bar on top but title it as big as the pages above do. */
const BIG_TITLE: Route["name"][] = ["home", "search", "favorites", "downloads", "profile"];

function Page(props: { route: Route; topBar?: JSX.Element; ownTitle?: OwnTitle; reportGlowCover?: ReportGlowCover }) {
  const route = props.route;
  switch (route.name) {
    case "home":
      return <HomePage />;
    case "album":
      return <AlbumPage id={route.id} topBar={props.topBar} reportGlowCover={props.reportGlowCover} />;
    case "albums":
      return <AlbumsPage type={route.type} />;
    case "artist":
      return <ArtistPage id={route.id} topBar={props.topBar} />;
    case "artists":
      return <ArtistsPage ownTitle={props.ownTitle} />;
    case "playlists":
      return <PlaylistsPage ownTitle={props.ownTitle} />;
    case "playlist":
      return <PlaylistPage id={route.id} topBar={props.topBar} reportGlowCover={props.reportGlowCover} />;
    case "search":
      return <SearchPage />;
    case "favorites":
      return <FavoritesPage />;
    case "genres":
      return <GenresPage ownTitle={props.ownTitle} />;
    case "genre":
      return <GenrePage genre={route.genre} />;
    case "radio":
      return <RadioPage ownTitle={props.ownTitle} />;
    case "library":
      return <LibraryPage />;
    case "downloads":
      return <DownloadsPage />;
    case "profile":
      return <ProfilePage />;
  }
}

function Library(props: { reportGlowCover?: (route: Route, coverArt: string | undefined) => void }) {
  const nav = useNav();
  const reportGlowCover = (route: () => Route): ReportGlowCover | undefined =>
    props.reportGlowCover && ((coverArt) => props.reportGlowCover?.(route(), coverArt));
  if (ANDROID) {
    // The system header leaves the content under the status bar here, so the
    // page draws its own header below it, as on the desktops.
    return (
      <NavStack testID="nav" state={nav} class="flex-1" style={{ backgroundColor: "transparent" }}>
        {(route, index) => (
          <NavPage title={title(route)} headerVisible={false} style={{ backgroundColor: "transparent" }}>
            {/* The header row sits outside the page, so the wrapper carries the page background behind it too. */}
            <View class={`flex-1 ${pageBgClass()}`}>
              {/* Detail pages take the bar into their content, so their artwork glow starts at the top edge. */}
              <If
                when={INLINE_BAR.includes(route.name)}
                else={
                  <>
                    <PageHeader
                      belowStatusBar
                      title={title(route)}
                      onBack={index() > 0 ? () => nav.pop() : undefined}
                      action={headerAction(route)}
                    />
                    <Page route={route} reportGlowCover={reportGlowCover(() => route)} />
                  </>
                }
              >
                <Page
                  route={route}
                  reportGlowCover={reportGlowCover(() => route)}
                  topBar={
                    <PageHeader belowStatusBar title={title(route)} onBack={index() > 0 ? () => nav.pop() : undefined} />
                  }
                />
              </If>
            </View>
          </NavPage>
        )}
      </NavStack>
    );
  }
  if (platform.os === "ios") {
    return (
      <NavStack testID="nav" state={nav} class="flex-1" style={{ backgroundColor: "transparent" }}>
        {(route, index) => (
          <NavPage
            title={title(route)}
            headerTransparent={isGlass()}
            headerShadowVisible={false}
            style={{ backgroundColor: "transparent" }}
            header={<PageHeader title={title(route)} onBack={index() > 0 ? () => nav.pop() : undefined} action={headerAction(route)} />}
          >
            <Page route={route} reportGlowCover={reportGlowCover(() => route)} />
          </NavPage>
        )}
      </NavStack>
    );
  }
  return (
    <View testID="nav" class="relative flex-1">
      <Each of={nav.routes()}>
        {(route, index) => {
          const top = () => index() === nav.routes().length - 1;
          return (
            <View
              class="absolute inset-0 flex-1 flex-col"
              style={{ display: top() ? "flex" : "none" }}
            >
              <If
                when={!OWN_TITLE.includes(route().name)}
                else={<Page route={route()} ownTitle={{ onBack: index() > 0 ? () => nav.pop() : undefined }} />}
              >
              <If
                when={INLINE_BAR.includes(route().name)}
                else={
                  <>
                    <If
                      when={BIG_TITLE.includes(route().name)}
                      else={
                        <PageHeader
                          title={title(route())}
                          onBack={index() > 0 ? () => nav.pop() : undefined}
                          action={headerAction(route())}
                        />
                      }
                    >
                      <PageTitle title={title(route())} onBack={index() > 0 ? () => nav.pop() : undefined}>
                        {headerAction(route())}
                      </PageTitle>
                    </If>
                    <Page route={route()} />
                  </>
                }
              >
                <Page
                  route={route()}
                  reportGlowCover={reportGlowCover(route)}
                  topBar={<PageHeader title={title(route())} onBack={index() > 0 ? () => nav.pop() : undefined} />}
                />
              </If>
              </If>
            </View>
          );
        }}
      </Each>
    </View>
  );
}

type TabRoute = "home" | "search" | "library" | "settings";
const TABS: { route: TabRoute; label: MessageKey; icon: IconName }[] = [
  { route: "home", label: "nav.home", icon: "House" },
  { route: "search", label: "nav.search", icon: "Search" },
  { route: "library", label: "nav.library", icon: "Library" },
  { route: "settings", label: "nav.settings", icon: "Settings" },
];

type Root = "home" | "search" | "favorites" | "playlists" | "artists" | "genres" | "radio" | "downloads" | "profile";
const SIDEBAR: { route: Root | "settings"; label: MessageKey; icon: IconName }[] = [
  { route: "home", label: "nav.home", icon: "House" },
  { route: "search", label: "nav.search", icon: "Search" },
  { route: "favorites", label: "nav.favorites", icon: "Heart" },
  { route: "playlists", label: "nav.playlists", icon: "ListMusic" },
  { route: "artists", label: "nav.artists", icon: "Users" },
  { route: "genres", label: "nav.genres", icon: "Tags" },
  { route: "radio", label: "nav.radio", icon: "Radio" },
  { route: "downloads", label: "nav.downloads", icon: "Download" },
  { route: "profile", label: "nav.profile", icon: "UserRound" },
  { route: "settings", label: "nav.settings", icon: "Settings" },
];

/** StepUnder's sidebar, on wide windows: each entry is the root of the stack. */
function Sidebar() {
  const nav = useNav();
  const active = (route: Root | "settings") => {
    if (route === "settings") return settingsOpen();
    const routes = nav.routes();
    return routes[0]?.name === route && (route !== "home" || routes.length === 1);
  };
  return (
    <View
      class={`${isGlass() ? "overflow-hidden" : "border-r border-border bg-sidebar"} pb-3 ${ANDROID ? "pt-[calc(env(safe-area-inset-top)+0.75rem)]" : "pt-3"} ${sidebarCollapsed() ? "w-16 items-center" : "w-56"}`}
      style={isGlass() ? glassSidebarStyle(playerBarSpace()) : playerBarSpace() ? { paddingBottom: playerBarSpace() } : undefined}
    >
      <View class="flex-row items-center gap-2 px-3 pb-3">
        <If when={!sidebarCollapsed()}>
          <View class="flex-1 flex-row items-center gap-2.5">
            <KansoMark size={28} accessibilityLabel={t("app.name")} />
            <Text class="line-clamp-1 text-lg font-bold text-foreground">{t("app.name")}</Text>
          </View>
        </If>
        <Button
          accessibilityLabel={t("nav.library")}
          class="rounded-(--radius) p-1.5 active:bg-muted"
          onPress={() => toggleSidebar()}
        >
          <Icon name={sidebarCollapsed() ? "PanelLeftOpen" : "PanelLeftClose"} size={18} color="muted-foreground" />
        </Button>
      </View>
      <Each of={SIDEBAR.filter((item) => item.route !== "downloads" || useDownloads().available())}>
        {(item) => (
          <Button
            testID={`side-${item().route}`}
            selected={active(item().route)}
            accessibilityLabel={t(item().label)}
            class={`mx-2 flex-row items-center gap-3 rounded-(--radius) px-3 py-2 ${
              active(item().route) ? "bg-sidebar-accent" : "active:bg-muted"
            }`}
            onPress={() => {
              const route = item().route;
              if (route === "settings") {
                openSettings();
                return;
              }
              const [root] = nav.routes();
              // Return to the section's root without remounting it if it's already in the stack.
              nav.setRoutes([root?.name === route ? root : { name: route }]);
            }}
          >
            <Icon name={item().icon} size={18} color={active(item().route) ? "primary" : "muted-foreground"} />
            <If when={!sidebarCollapsed()}>
              <Text class="text-sm text-foreground">{t(item().label)}</Text>
            </If>
          </Button>
        )}
      </Each>
    </View>
  );
}

/** Phone navigation: three section roots and a shortcut to the settings dialog. */
function TabBar() {
  const nav = useNav();
  const root = () => nav.routes()[0]?.name;
  const active = (route: TabRoute) => settingsOpen() ? route === "settings" : root() === route;
  return (
    <View
      class={`flex-row border-t border-border pb-[env(safe-area-inset-bottom)] ${isGlass() ? "" : "bg-background"}`}
      style={glassBarStyle()}
    >
      <Each of={TABS}>
        {(tab) => (
          <Button
            testID={`tab-${tab().route}`}
            selected={active(tab().route)}
            class="flex-1 items-center gap-0.5 py-2"
            onPress={() => {
              const route = tab().route;
              if (route === "settings") openSettings();
              else if (root() === route) nav.popToRoot();
              else nav.setRoutes([{ name: route }]);
            }}
          >
            <Icon name={tab().icon} size={22} color={active(tab().route) ? "primary" : "muted-foreground"} />
            <Text class={`text-xs ${active(tab().route) ? "text-primary" : "text-muted-foreground"}`}>
              {t(tab().label)}
            </Text>
          </Button>
        )}
      </Each>
    </View>
  );
}

function Toasts() {
  const player = usePlayer();
  const bottomOffset = () => {
    const tabSpace = wide() ? 0 : 60;
    const barSpace = playerBarSpace() || (player.current() || player.station() ? (wide() ? 96 : 82) : 0);
    return tabSpace + barSpace + 16;
  };
  return (
    <View
      class={`absolute gap-2 ${wide() ? "right-4 w-88" : "inset-x-4"}`}
      style={{ bottom: bottomOffset(), pointerEvents: "none" }}
    >
      <Each of={toasts()}>
        {(item) => (
          <View class="rounded-(--radius) border border-border bg-popover p-3 shadow-lg" style={glassPopoverStyle()}>
            <Text class="font-medium text-popover-foreground">{item().title}</Text>
            <If when={item().description}>
              <Text class="text-sm text-muted-foreground">{item().description}</Text>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

/** Liquid Glass only: the playing track's artwork, heavily blurred behind every panel. */
function GlassBackdrop() {
  const player = usePlayer();
  const coverSrc = () => {
    if (!isGlass()) return undefined;
    return coverSource(player.current()?.coverArt, 120);
  };
  return (
    <If when={coverSrc()}>
      <View
        testID="glass-backdrop"
        class="absolute inset-0 overflow-hidden"
        style={{ pointerEvents: "none", opacity: glassBackdropOpacity() }}
      >
        <Image
          src={coverSrc()}
          class="size-full"
          style={{ filter: "blur(90px)", transform: [{ scale: 1.25 }] }}
        />
        <If when={glassBackdropVeilStyle()}>
          <View class="absolute inset-0" style={glassBackdropVeilStyle()} />
        </If>
      </View>
    </If>
  );
}

const PANEL_WIDTH = 320;
const PANEL_MS = 320;

function QueuePanel() {
  const player = usePlayer();
  const lyricsWanted = () => sideLyrics() && !!player.current();
  const queueWanted = () => player.queueOpen();
  const open = () => (queueWanted() || lyricsWanted()) && !player.nowPlayingOpen();
  // While it slides out, keep showing what it showed rather than going blank.
  type Kept = { queue: boolean; lyrics: boolean };
  const kept = computed((previous: Kept | undefined): Kept =>
    open() || !previous ? { queue: queueWanted(), lyrics: lyricsWanted() } : previous,
  );
  const showLyrics = () => kept().lyrics;
  const showQueue = () => kept().queue;
  // Slides in from the right edge: the column grows while its content glides in with it.
  const { mounted, shown } = presence(open, PANEL_MS);
  let column: ViewRef | undefined;
  effect(() => {
    shown();
    column?.animateLayout({ type: "bezier", bezier: [0.22, 1, 0.36, 1], duration: PANEL_MS });
  });
  // The glass panel floats with an 8px margin on each side.
  const width = () => (shown() ? PANEL_WIDTH + (isGlass() ? 16 : 0) : 0);
  return (
    <If when={mounted()}>
      <View
        ref={(node) => (column = node)}
        class="shrink-0 overflow-hidden"
        style={{ width: width(), pointerEvents: shown() ? "auto" : "none" }}
      >
        <View
          testID="queue-panel"
          class={`w-80 flex-1 pt-2 ${isGlass() ? "overflow-hidden" : "border-l border-border bg-sidebar"}`}
          style={[
            isGlass() ? glassSidebarStyle(playerBarSpace()) : playerBarSpace() ? { paddingBottom: playerBarSpace() } : undefined,
            fadeSlideStyle(shown(), { x: 48, ms: PANEL_MS }),
          ]}
        >
          <If when={showLyrics()}>
            <View testID="side-lyrics" class={`min-h-0 flex-1 ${showQueue() ? "border-b border-border" : ""}`}>
              <LyricsView compact />
            </View>
          </If>
          <If when={showQueue()}>
            <View class="min-h-0 flex-1">
              <QueueView onClose={() => player.setQueueOpen(false)} />
            </View>
          </If>
        </View>
      </View>
    </If>
  );
}

const wide = wideLayout;

function WindowHeader() {
  const win = currentWindow();
  const player = usePlayer();
  const heading = () => (player.playing() ? player.current()?.title ?? player.station()?.name : undefined) || t("app.name");
  return (
    <View
      testID="window-header"
      class={`shrink-0 flex-row items-center border-b border-border px-3 ${isGlass() ? "" : "bg-background"}`}
      style={[{ height: integratedTitleBar?.height, paddingRight: win.titleBar().right + 12 }, glassBarStyle({ lighter: true })]}
      desktop={{ windowDrag: true }}
    >
      <KansoMark size={18} class="mr-2.5" accessibilityLabel={t("app.name")} />
      <Text class="min-w-0 flex-1 line-clamp-1 text-sm font-medium text-foreground">{heading()}</Text>
    </View>
  );
}

function WideLibrary() {
  const nav = useNav();
  const activeRoute = () => nav.routes().at(-1);
  const glow = signal<{ route: Route; coverArt?: string }>();
  const coverArt = () => {
    const current = glow();
    return current?.route === activeRoute() ? current?.coverArt : undefined;
  };
  function reportGlowCover(route: Route, coverArt: string | undefined) {
    // A hidden page can still finish loading; only the active one lights the shell.
    // The route read stays tracked: a page's effect reports again when it becomes the active one.
    if (route === activeRoute()) untracked(() => glow.set({ route, coverArt }));
  }
  return (
    <View class="relative flex-1 overflow-hidden">
      <If when={isGlass() && (activeRoute()?.name === "album" || activeRoute()?.name === "playlist")}>
        <AlbumGlow coverArt={coverArt()} />
      </If>
      <View class="flex-1 flex-row">
        <Sidebar />
        <Library reportGlowCover={reportGlowCover} />
        <QueuePanel />
      </View>
      <NowPlayingPane bottomInset={playerBarSpace()} />
    </View>
  );
}

export function App() {
  const servers = useServers();
  const player = usePlayer();
  const nav = useNav();
  void boot();

  // What StepUnder's providers did in effects.
  let lastServer: string | null | undefined;
  effect(() => {
    const id = servers.activeId();
    if (!booted()) return;
    // Untracked: these change the player and the routes, and the effect follows only the server.
    untracked(() => {
      player.syncServer();
      // Another server's pages would show ids it does not have.
      if (lastServer && id && lastServer !== id) nav.setRoutes([{ name: "home" }]);
    });
    lastServer = id;
  });
  effect(() => {
    if (lifecycle() === "active") untracked(() => player.reconcileSleepTimer());
  });
  effect(() => {
    if (network().kind !== "none") servers.reconnect();
  });

  return (
    <View class="flex-1 bg-background" style={glassCanvasStyle()}>
      <GlassBackdrop />
      <If when={integratedTitleBar}>
        <WindowHeader />
      </If>
      <If when={booted()} else={<View class="flex-1" />}>
        <If when={servers.client()} else={<SetupPage />}>
          <View class="relative flex-1">
            <If when={wide()} else={<Library />}>
              <WideLibrary />
            </If>
            <PlayerBar />
          </View>
          <If when={!wide()}>
            <TabBar />
          </If>
          <NowPlaying />
          <PlaylistDialogs />
          <SongDialogs />
          <ArtistDialogs />
          <AlbumDialogs />
          <SettingsDialog titleBarHeight={integratedTitleBar?.height} />
        </If>
      </If>
      <Toasts />
    </View>
  );
}
