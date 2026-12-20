import { Scroll, Text } from "nsh";
import { Button } from "../components/button";
import { Icon, type IconName } from "../components/icon";
import { floatingScrollInset } from "../components/player-bar";
import { t, type MessageKey } from "../i18n";
import { pageBgClass } from "../lib/glass";
import { useNav, type Route } from "../navigation";
import { openSettings } from "../state/settings-dialog";

const LINKS: { route: Route | { name: "settings" }; label: MessageKey; icon: IconName }[] = [
  { route: { name: "playlists" }, label: "nav.playlists", icon: "ListMusic" },
  { route: { name: "favorites" }, label: "nav.favorites", icon: "Heart" },
  { route: { name: "artists" }, label: "nav.artists", icon: "Users" },
  { route: { name: "albums", type: "alphabeticalByName", title: "" }, label: "nav.albums", icon: "Disc3" },
  { route: { name: "genres" }, label: "nav.genres", icon: "Tags" },
  { route: { name: "radio" }, label: "nav.radio", icon: "Radio" },
  { route: { name: "downloads" }, label: "nav.downloads", icon: "Download" },
  { route: { name: "profile" }, label: "nav.profile", icon: "UserRound" },
  { route: { name: "settings" }, label: "nav.settings", icon: "Settings" },
];

export function LibraryPage() {
  return (
    <Scroll
      class={`flex-1 ${pageBgClass()}`}
      contentClass="px-3 pt-3"
      contentStyle={{ paddingBottom: 12 + floatingScrollInset().bottom }}
      scrollbarInset={floatingScrollInset()}
    >
      <Each of={LINKS}>
        {(link) => (
          <Button
            testID={`library-${link().route.name}`}
            class="flex-row items-center gap-4 rounded-(--radius) px-3 py-4 active:bg-muted"
            onPress={() => {
              const route = link().route;
              if (route.name === "settings") openSettings();
              else useNav().push(route.name === "albums" ? { ...route, title: t(link().label) } : route);
            }}
          >
            <Icon name={link().icon} size={22} color="primary" />
            <Text class="flex-1 text-base text-foreground">{t(link().label)}</Text>
            <Icon name="ChevronRight" size={18} color="muted-foreground" />
          </Button>
        )}
      </Each>
    </Scroll>
  );
}
