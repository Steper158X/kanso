import { Storage } from "nsh";
import { SecureStore } from "kanso-native";

/**
 * Server passwords, in the platform's credential store through the app's
 * own nshm (`ext/kanso-native`): Windows' Credential Manager, the Secret
 * Service on Linux, the Keychain on Apple platforms, the Android Keystore.
 * StepUnder did the same through a Tauri command.
 *
 * Where the platform has no store (a Linux without a Secret Service daemon),
 * a password lives in memory for the session only: it is never written
 * anywhere in the clear. Passwords that an earlier Kanso kept in `Storage`
 * move to the credential store the first time they are read.
 */
export interface SecretBackend {
  save(account: string, secret: string): Promise<void>;
  get(account: string): Promise<string | null>;
  delete(account: string): Promise<void>;
}

const SERVICE = "Kanso";
const legacyKey = (account: string) => `kanso:secret:${account}`;

/** Session-only passwords where the platform has no credential store. */
const session = new Map<string, string>();
let nativeOk: Promise<boolean> | undefined;
const native = () => (nativeOk ??= SecureStore.available().catch(() => false));

const platformBackend: SecretBackend = {
  async save(account, secret) {
    if (!(await native())) {
      session.set(account, secret);
      return;
    }
    await SecureStore.set(SERVICE, account, secret);
    await Storage.removeItem(legacyKey(account));
  },
  async get(account) {
    if (!(await native())) return session.get(account) ?? null;
    const saved = await SecureStore.get(SERVICE, account);
    if (saved !== null) return saved;
    // An earlier version kept it in Storage, unencrypted: move it.
    const legacy = await Storage.getItem(legacyKey(account));
    if (legacy === null) return null;
    await SecureStore.set(SERVICE, account, legacy);
    await Storage.removeItem(legacyKey(account));
    return legacy;
  },
  async delete(account) {
    session.delete(account);
    await Storage.removeItem(legacyKey(account));
    if (await native()) await SecureStore.delete(SERVICE, account);
  },
};

let backend: SecretBackend = platformBackend;

/** Whether passwords are kept across launches (the platform has a credential store). */
export function secretsPersist(): Promise<boolean> {
  return native();
}

/** Switches where secrets go (tests); `undefined` restores the platform's store. */
export function setSecretBackend(next: SecretBackend | undefined) {
  backend = next ?? platformBackend;
}

export function secretAccount(serverId: string) {
  return `server-${serverId}`;
}

export async function saveSecret(account: string, secret: string): Promise<void> {
  await backend.save(account, secret);
}

export async function getSecret(account: string): Promise<string | null> {
  try {
    return await backend.get(account);
  } catch (error) {
    console.error("Failed to read secret", error);
    return null;
  }
}

export async function deleteSecret(account: string): Promise<void> {
  try {
    await backend.delete(account);
  } catch (error) {
    console.error("Failed to delete secret", error);
  }
}
