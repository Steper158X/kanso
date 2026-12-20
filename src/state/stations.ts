import { signal } from "nsh";
import type { SubsonicClient } from "../lib/subsonic";
import type { InternetRadioStation, InternetRadioStationInput } from "../lib/types";
import { useServers } from "./servers";

type StationsClient = Pick<
  SubsonicClient,
  | "getInternetRadioStations"
  | "createInternetRadioStation"
  | "updateInternetRadioStation"
  | "deleteInternetRadioStation"
  | "isAdmin"
>;

export type StationDialog =
  | { kind: "none" }
  | { kind: "form"; station?: InternetRadioStation }
  | { kind: "delete"; station: InternetRadioStation };

/** Why a station form cannot be saved yet, as an i18n key, or null when it can. */
export function stationFormProblem(input: InternetRadioStationInput): "stations.form.nameRequired" | "stations.form.urlInvalid" | null {
  if (!input.name.trim()) return "stations.form.nameRequired";
  if (!isHttpUrl(input.streamUrl)) return "stations.form.urlInvalid";
  if (input.homePageUrl?.trim() && !isHttpUrl(input.homePageUrl)) return "stations.form.urlInvalid";
  return null;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function cleanInput(input: InternetRadioStationInput): InternetRadioStationInput {
  const homePageUrl = input.homePageUrl?.trim();
  return { name: input.name.trim(), streamUrl: input.streamUrl.trim(), ...(homePageUrl ? { homePageUrl } : {}) };
}

/**
 * The server's internet radio stations, and for admins the dialogs that add,
 * edit and delete them. A refused change throws, so the dialog that asked
 * shows the error; nothing else reports it.
 */
export function createStationsStore(client: () => StationsClient | null) {
  const stations = signal<InternetRadioStation[]>([]);
  const loading = signal(false);
  const error = signal<unknown>(null);
  const admin = signal(false);
  const dialog = signal<StationDialog>({ kind: "none" });
  let loadedFor: StationsClient | null = null;
  let request = 0;

  async function reload() {
    const api = client();
    if (!api) return;
    const id = ++request;
    if (loadedFor !== api) {
      // Another server or login: forget the last one's stations and role.
      stations.set([]);
      admin.set(false);
      loadedFor = api;
      void api.isAdmin().then((value) => {
        if (loadedFor === api) admin.set(value);
      });
    }
    loading.set(true);
    error.set(null);
    try {
      const list = await api.getInternetRadioStations();
      if (id !== request) return;
      stations.set([...list].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) {
      if (id === request) error.set(e);
    } finally {
      if (id === request) loading.set(false);
    }
  }

  const closeDialog = () => dialog.set({ kind: "none" });

  async function save(input: InternetRadioStationInput) {
    const api = client();
    const current = dialog();
    if (!api || current.kind !== "form") return;
    const clean = cleanInput(input);
    if (current.station) await api.updateInternetRadioStation(current.station.id, clean);
    else await api.createInternetRadioStation(clean);
    closeDialog();
    await reload();
  }

  async function confirmDelete() {
    const api = client();
    const current = dialog();
    if (!api || current.kind !== "delete") return;
    await api.deleteInternetRadioStation(current.station.id);
    closeDialog();
    await reload();
  }

  return {
    stations: () => stations(),
    loading: () => loading(),
    error: () => error(),
    /** From getUser's adminRole: only admins may change stations. */
    isAdmin: () => admin(),
    dialog: () => dialog(),
    reload,
    openCreate: () => dialog.set({ kind: "form" }),
    openEdit: (station: InternetRadioStation) => dialog.set({ kind: "form", station }),
    openDelete: (station: InternetRadioStation) => dialog.set({ kind: "delete", station }),
    closeDialog,
    save,
    confirmDelete,
  };
}

export type StationsStore = ReturnType<typeof createStationsStore>;

let shared: StationsStore | undefined;

export function useStations(): StationsStore {
  shared ??= createStationsStore(() => useServers().client());
  return shared;
}
