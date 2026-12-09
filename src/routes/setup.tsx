import { Scroll, Text, View } from "nsh";
import { ServerForm } from "../components/server-form";
import { t } from "../i18n";
import { pageBgClass } from "../lib/glass";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";

export function SetupPage() {
  const servers = useServers();
  return (
    <Scroll class={`flex-1 ${pageBgClass()}`} contentClass="items-center px-5 pt-[calc(env(safe-area-inset-top)+3rem)] pb-10">
      <View class="w-full max-w-lg gap-6">
        <View class="items-center gap-2">
          <Text class="text-3xl font-bold text-foreground">{t("app.name")}</Text>
          <Text class="text-2xl font-semibold text-foreground">{t("setup.title")}</Text>
          <Text class="text-center text-sm text-muted-foreground">{t("setup.subtitle")}</Text>
        </View>
        <If when={servers.servers().length === 0}>
          <Text class="text-sm text-muted-foreground">{t("setup.firstRunHint")}</Text>
        </If>
        <ServerForm
          submitLabel={t("action.connect")}
          onSubmit={async (input) => {
            const server = await servers.addServer(input);
            toast(t("toast.connected", { name: server.name }), undefined, "success");
          }}
        />
      </View>
    </Scroll>
  );
}
