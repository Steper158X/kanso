import { expect, test } from "nsh/test";
import { SubsonicError } from "../lib/subsonic";
import type { InternetRadioStation, InternetRadioStationInput } from "../lib/types";
import { createStationsStore, stationFormProblem } from "./stations";

/** A server holding stations in memory; `refuse` makes changes fail as a non-admin would. */
function fakeClient(options: { admin?: boolean; refuse?: boolean } = {}) {
  let next = 3;
  const stations: InternetRadioStation[] = [
    { id: "1", name: "Zeta", streamUrl: "https://z.example/live" },
    { id: "2", name: "Alpha", streamUrl: "https://a.example/live", homePageUrl: "https://a.example" },
  ];
  const changes: string[] = [];
  const guard = () => {
    if (options.refuse) throw new SubsonicError(50, "User not authorized");
  };
  return {
    changes,
    getInternetRadioStations: async () => stations.map((station) => ({ ...station })),
    isAdmin: async () => options.admin ?? false,
    createInternetRadioStation: async (input: InternetRadioStationInput) => {
      guard();
      changes.push(`create:${input.name}:${input.homePageUrl ?? ""}`);
      stations.push({ id: String(next++), ...input });
    },
    updateInternetRadioStation: async (id: string, input: InternetRadioStationInput) => {
      guard();
      changes.push(`update:${id}:${input.name}`);
      Object.assign(stations.find((station) => station.id === id)!, input);
    },
    deleteInternetRadioStation: async (id: string) => {
      guard();
      changes.push(`delete:${id}`);
      stations.splice(stations.findIndex((station) => station.id === id), 1);
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("loads stations by name and the admin role", async () => {
  const api = fakeClient({ admin: true });
  const store = createStationsStore(() => api);
  await store.reload();
  await tick();
  expect(store.stations().map((station) => station.name)).toEqual(["Alpha", "Zeta"]);
  expect(store.isAdmin()).toBe(true);

  const plain = createStationsStore(() => fakeClient());
  await plain.reload();
  await tick();
  expect(plain.isAdmin()).toBe(false);
});

test("admins add, edit and delete stations", async () => {
  const api = fakeClient({ admin: true });
  const store = createStationsStore(() => api);
  await store.reload();

  store.openCreate();
  await store.save({ name: "  Beta ", streamUrl: " https://b.example/s ", homePageUrl: " " });
  expect(store.dialog().kind).toBe("none");
  expect(api.changes).toEqual(["create:Beta:"]);
  expect(store.stations().map((station) => station.name)).toEqual(["Alpha", "Beta", "Zeta"]);

  store.openEdit(store.stations()[2]);
  await store.save({ name: "Omega", streamUrl: "https://z.example/live" });
  store.openDelete(store.stations()[0]);
  await store.confirmDelete();
  expect(api.changes).toEqual(["create:Beta:", "update:1:Omega", "delete:2"]);
  expect(store.stations().map((station) => station.name)).toEqual(["Beta", "Omega"]);
});

test("a refused change throws and keeps the dialog open", async () => {
  const store = createStationsStore(() => fakeClient({ admin: true, refuse: true }));
  await store.reload();
  store.openDelete(store.stations()[0]);
  let error: unknown;
  await store.confirmDelete().catch((e) => (error = e));
  expect((error as SubsonicError).code).toBe(50);
  expect(store.dialog().kind).toBe("delete");
  expect(store.stations().length).toBe(2);
});

test("checks the station form", () => {
  expect(stationFormProblem({ name: " ", streamUrl: "https://x" })).toBe("stations.form.nameRequired");
  expect(stationFormProblem({ name: "X", streamUrl: "ftp://x" })).toBe("stations.form.urlInvalid");
  expect(stationFormProblem({ name: "X", streamUrl: "https://x", homePageUrl: "nope" })).toBe("stations.form.urlInvalid");
  expect(stationFormProblem({ name: "X", streamUrl: "https://x", homePageUrl: "" })).toBe(null);
});
