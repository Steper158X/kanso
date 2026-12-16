import { computed, Image, Picker, Scroll, signal, Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import { Button } from "./button";
import { Check } from "./controls";
import { t } from "../i18n";
import { glassPopoverStyle, isGlass } from "../lib/glass";
import { keyed } from "../lib/keyed";
import { usePlaylists, type CoverImage } from "../state/playlists";
import { Cover } from "./cover";
import { PopupDialog } from "./title-bar";

function Panel(props: {
  testID: string;
  open: boolean;
  title: string;
  description?: string;
  role?: "dialog" | "alertdialog";
  children: JSX.Element;
}) {
  const playlists = usePlaylists();
  return (
    <PopupDialog
      testID={props.testID}
      open={props.open}
      role={props.role}
      label={props.title}
      onClose={() => playlists.closeDialog()}
      class={`max-h-[80%] max-w-md gap-3 rounded-xl border border-border p-5 ${isGlass() ? "" : "bg-popover"}`}
      style={glassPopoverStyle()}
    >
      <Text class="text-lg font-semibold text-popover-foreground">{props.title}</Text>
      <If when={props.description}>
        <Text class="text-sm text-muted-foreground">{props.description}</Text>
      </If>
      {props.children}
    </PopupDialog>
  );
}

function Actions(props: { confirm: string; busy: boolean; destructive?: boolean; disabled?: boolean; onConfirm: () => void }) {
  const playlists = usePlaylists();
  return (
    <View class="flex-row justify-end gap-2 pt-2">
      <Button class="rounded-(--radius) px-4 py-2 active:bg-muted" onPress={() => playlists.closeDialog()}>
        <Text class="text-foreground">{t("action.cancel")}</Text>
      </Button>
      <Button
        testID="dialog-confirm"
        busy={props.busy}
        disabled={props.disabled}
        class={`rounded-(--radius) px-4 py-2 ${props.destructive ? "bg-destructive" : "bg-primary"}`}
        onPress={() => props.onConfirm()}
      >
        <Text class={props.destructive ? "text-white" : "text-primary-foreground"}>{props.confirm}</Text>
      </Button>
    </View>
  );
}

/** The dialog open now, or the last one while it closes: a new one each time a dialog opens. */
function lastOpened<T>(current: () => T | undefined) {
  let last: T | undefined;
  return computed(() => (last = current() ?? last));
}

/** Create or edit a playlist. */
function FormDialog() {
  const playlists = usePlaylists();
  const current = () => {
    const dialog = playlists.dialog();
    return dialog.kind === "form" ? dialog : undefined;
  };
  // The fields start again from the playlist each time the dialog opens, and keep their values
  // while it closes.
  const opened = lastOpened(current);
  const name = keyed(opened, (dialog) => dialog?.playlist?.name ?? "");
  const comment = keyed(opened, (dialog) => dialog?.playlist?.comment ?? "");
  const isPublic = keyed(opened, (dialog) => dialog?.playlist?.public ?? false);
  /** `undefined` keeps the cover, `null` removes the custom one. */
  const image = keyed<unknown, CoverImage | null | undefined>(opened, () => undefined);
  const preview = keyed<unknown, string | null>(opened, () => null);
  const busy = signal(false);
  const error = keyed(opened, () => "");

  // StepUnder resized covers on a canvas (lib/image.ts); the system picker
  // scales them down natively here.
  async function pickCover() {
    const [picked] = await Picker.pickImages({ maxDimension: 1200, format: "compatible", quality: 0.9 });
    if (!picked) return;
    image.set({ blob: picked.file, filename: picked.file.name || "cover.jpg" });
    preview.set(URL.createObjectURL(picked.file));
  }
  async function submit() {
    if (!name().trim() || busy()) return;
    busy.set(true);
    error.set("");
    try {
      await playlists.submitForm({ name: name(), comment: comment(), isPublic: isPublic(), image: image() });
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    } finally {
      busy.set(false);
    }
  }
  const editing = () => Boolean(current()?.playlist);
  return (
    <Panel
      testID="playlist-form"
      open={Boolean(current())}
      title={t(editing() ? "playlist.form.editTitle" : "playlist.form.createTitle")}
      description={current()?.songs.length ? t("playlist.form.pendingSongs", { count: current()!.songs.length }) : undefined}
    >
      <View class="flex-row items-center gap-3">
        <If
          when={preview()}
          else={<Cover id={image() === null ? undefined : current()?.playlist?.coverArt} size={160} class="size-20" />}
        >
          <Image src={preview()!} class="size-20 rounded-(--radius)" />
        </If>
        <View class="flex-1 gap-2">
          <Button
            testID="playlist-cover"
            class="rounded-(--radius) border border-input px-3 py-2 active:bg-muted"
            onPress={() => void pickCover().catch(() => error.set(t("playlist.form.imageDecode")))}
          >
            <Text class="text-center text-sm text-foreground">
              {t(preview() || current()?.playlist?.coverArt ? "playlist.form.changeImage" : "playlist.form.chooseImage")}
            </Text>
          </Button>
          <If when={preview() || (editing() && image() !== null)}>
            <Button
              class="rounded-(--radius) px-3 py-1 active:bg-muted"
              onPress={() => {
                if (preview()) {
                  image.set(undefined);
                  preview.set(null);
                } else image.set(null);
              }}
            >
              <Text class="text-center text-xs text-muted-foreground">
                {t(preview() ? "playlist.form.discardImage" : "playlist.form.removeImage")}
              </Text>
            </Button>
          </If>
          <If when={image() === null}>
            <Text class="text-xs text-muted-foreground">{t("playlist.form.imageRemoved")}</Text>
          </If>
        </View>
      </View>
      <Text class="text-sm font-medium text-foreground">{t("playlist.form.name")}</Text>
      <Input
        testID="playlist-name"
        value={name()}
        placeholder={t("playlist.form.namePlaceholder")}
        class="rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground"
        onChange={({ value }) => name.set(value)}
        onSubmit={() => void submit()}
      />
      <Text class="text-sm font-medium text-foreground">{t("playlist.form.comment")}</Text>
      <Input
        value={comment()}
        placeholder={t("playlist.form.commentPlaceholder")}
        class="rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground"
        onChange={({ value }) => comment.set(value)}
      />
      <View class="flex-row items-center gap-3">
        <Check checked={isPublic()} accessibilityLabel={t("playlist.form.public")} onChange={(checked) => isPublic.set(checked)} />
        <View class="flex-1">
          <Text class="text-foreground">{t("playlist.form.public")}</Text>
          <Text class="text-xs text-muted-foreground">{t("playlist.form.publicHint")}</Text>
        </View>
      </View>
      <If when={error()}>
        <Text class="text-sm text-destructive">{error()}</Text>
      </If>
      <Actions
        confirm={t(editing() ? "action.save" : "playlist.form.create")}
        busy={busy()}
        disabled={!name().trim()}
        onConfirm={() => void submit()}
      />
    </Panel>
  );
}

function AddToDialog() {
  const playlists = usePlaylists();
  const current = () => {
    const dialog = playlists.dialog();
    return dialog.kind === "add" ? dialog : undefined;
  };
  // Cleared each time the dialog opens; kept while it closes.
  const filter = keyed(lastOpened(current), () => "");
  const busyId = signal("");
  const shown = () => {
    const term = filter().trim().toLowerCase();
    return playlists.editable().filter((playlist) => !term || playlist.name.toLowerCase().includes(term));
  };
  return (
    <Panel
      testID="playlist-add"
      open={Boolean(current())}
      title={t("playlist.addTo.title")}
      description={t("playlist.addTo.description", { count: current()?.songs.length ?? 0 })}
    >
      <Input
        value={filter()}
        placeholder={t("playlist.addTo.filter")}
        class="rounded-(--radius) border border-input px-3 py-2 text-foreground placeholder:text-muted-foreground"
        onChange={({ value }) => filter.set(value)}
      />
      <If when={shown().length}>
        <Scroll class="max-h-80" contentClass="gap-0.5">
          <Each of={shown()}>
        {(playlist) => (
          <Button
            testID={`add-to-${playlist().id}`}
            busy={busyId() === playlist().id}
            class="flex-row items-center gap-3 rounded-(--radius) p-2 active:bg-muted"
            onPress={() => {
              busyId.set(playlist().id);
              void playlists
                .addTo(playlist())
                .then(() => playlists.closeDialog(), () => {})
                .finally(() => busyId.set(""));
            }}
          >
            <Cover id={playlist().coverArt} size={80} class="size-10" />
            <Text class="flex-1 line-clamp-1 text-foreground">{playlist().name}</Text>
          </Button>
        )}
          </Each>
        </Scroll>
      </If>
      <If when={!shown().length}>
        <Text class="p-4 text-center text-sm text-muted-foreground">
          {t(playlists.editable().length ? "playlist.addTo.noMatch" : "playlist.addTo.none")}
        </Text>
      </If>
      <Button
        testID="playlist-add-new"
        class="rounded-(--radius) border border-input px-4 py-2 active:bg-muted"
        onPress={() => playlists.openCreate(current()?.songs ?? [])}
      >
        <Text class="text-center text-foreground">{t("playlists.create")}</Text>
      </Button>
    </Panel>
  );
}

function DeleteDialog() {
  const playlists = usePlaylists();
  const current = () => {
    const dialog = playlists.dialog();
    return dialog.kind === "delete" ? dialog : undefined;
  };
  const busy = signal(false);
  return (
    <Panel
      testID="playlist-delete"
      role="alertdialog"
      open={Boolean(current())}
      title={t("playlist.delete.title")}
      description={t("playlist.delete.description", { name: current()?.playlist.name ?? "" })}
    >
      <Actions
        confirm={t("action.delete")}
        destructive
        busy={busy()}
        onConfirm={() => {
          busy.set(true);
          void playlists.confirmDelete().finally(() => busy.set(false));
        }}
      />
    </Panel>
  );
}

/** The playlists store's dialogs; mounted once by the app. */
export function PlaylistDialogs() {
  return (
    <>
      <FormDialog />
      <AddToDialog />
      <DeleteDialog />
    </>
  );
}
