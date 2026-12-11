import { expect, test } from "nsh/test";
import { deleteSecret, getSecret, saveSecret, secretAccount, secretsPersist } from "./secrets";
import { readSetting, writeSetting } from "./storage";

test("settings round-trip as JSON", async () => {
  expect(await readSetting("volume", 0.5)).toBe(0.5);
  await writeSetting("volume", 0.8);
  await writeSetting("queue", { ids: ["a", "b"] });
  expect(await readSetting("volume", 0.5)).toBe(0.8);
  expect(await readSetting("queue", { ids: [] as string[] })).toEqual({ ids: ["a", "b"] });
  await writeSetting("volume", undefined);
  expect(await readSetting("volume", 0.5)).toBe(0.5);
});

test("secrets save, read and delete", async () => {
  const account = secretAccount("s1");
  // The platform's store outlives a run: clear what an interrupted one left.
  await deleteSecret(account);
  expect(await getSecret(account)).toBeNull();
  await saveSecret(account, "pw");
  expect(await getSecret(account)).toBe("pw");
  await deleteSecret(account);
  expect(await getSecret(account)).toBeNull();
});

test("passwords kept in Storage by an earlier version move to the credential store", async () => {
  // Without a credential store (a Linux CI runner has no Secret Service) passwords stay in memory only.
  if (!(await secretsPersist())) return;
  const { Storage } = await import("nsh");
  await deleteSecret("server-old");
  await Storage.setItem("kanso:secret:server-old", "legacy-pw");
  expect(await getSecret("server-old")).toBe("legacy-pw");
  expect(await Storage.getItem("kanso:secret:server-old")).toBeNull();
  expect(await getSecret("server-old")).toBe("legacy-pw");
  await deleteSecret("server-old");
  expect(await getSecret("server-old")).toBeNull();
});
