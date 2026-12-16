import { batch, signal, untracked, type Accessor } from "nsh";
import { deleteSecret, getSecret, saveSecret, secretAccount } from "../lib/secrets";
import { readSetting, writeSetting } from "../lib/storage";
import {
  normalizeServerUrl as normalizeUrl,
  SubsonicClient,
  subsonicErrorKey,
} from "../lib/subsonic";
import type { ServerConfig, ServerInput } from "../lib/types";

export type ConnectResult = "connected" | "need-password";

export interface ServersStore {
  servers: Accessor<ServerConfig[]>;
  activeId: Accessor<string | null>;
  activeServer: Accessor<ServerConfig | null>;
  client: Accessor<SubsonicClient | null>;
  passwords: Accessor<Record<string, string>>;
  ready: Accessor<boolean>;
  connectingId: Accessor<string | null>;
  startupError: Accessor<string | null>;
  clearStartupError: () => void;
  /** Loads saved servers and reconnects to the last one; call once at startup. */
  init: () => Promise<void>;
  addServer: (input: ServerInput) => Promise<ServerConfig>;
  updateServer: (id: string, input: ServerInput) => Promise<ServerConfig>;
  removeServer: (id: string) => Promise<void>;
  connect: (id: string) => Promise<ConnectResult>;
  connectWithPassword: (id: string, password: string, remember: boolean) => Promise<void>;
  disconnect: () => Promise<void>;
  /**
   * Retries the active server when it has a password but no client. StepUnder
   * ran it on the browser's `online` event; call it from an `effect` on nsh's
   * `network()` once the UI exists.
   */
  reconnect: () => void;
  /**
   * The client once the active server is reachable: waits for a connection in
   * progress (the one `init` starts, say) and retries a failed one first.
   * `null` when there is no server to connect to or it cannot be reached.
   */
  whenConnected: () => Promise<SubsonicClient | null>;
}

function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `srv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function buildClient(server: ServerConfig, password: string) {
  return new SubsonicClient({ url: server.url, username: server.username, password });
}

function defaultName(name: string, url: string, username: string): string {
  const trimmed = name.trim();
  if (trimmed) return trimmed;
  try {
    return new URL(url).host;
  } catch {
    return username;
  }
}

function isServerConfig(value: unknown): value is ServerConfig {
  if (!value || typeof value !== "object") return false;
  const server = value as ServerConfig;
  return (
    typeof server.id === "string" &&
    typeof server.name === "string" &&
    typeof server.url === "string" &&
    typeof server.username === "string"
  );
}

/**
 * Saved Navidrome servers and the connected client. StepUnder kept this in a
 * Solid context provider; here it is a plain store (`useServers()` gives the
 * app's one), so it works outside components and in tests.
 */
export function createServersStore(): ServersStore {
  const servers = signal<ServerConfig[]>([]);
  const passwords = signal<Record<string, string>>({});
  const activeId = signal<string | null>(null);
  const client = signal<SubsonicClient | null>(null);
  const ready = signal(false);
  const connectingId = signal<string | null>(null);
  const startupError = signal<string | null>(null);

  const activeServer = () => servers().find((server) => server.id === activeId()) ?? null;
  /** The connection attempt in progress, if any. */
  let attempt: Promise<unknown> | null = null;

  function track<T>(promise: Promise<T>): Promise<T> {
    attempt = promise;
    const settle = () => {
      if (attempt === promise) attempt = null;
    };
    promise.then(settle, settle);
    return promise;
  }

  async function persistServers(next: ServerConfig[]) {
    servers.set(next);
    await writeSetting("servers", next);
  }

  function setPasswordFor(id: string, value: string | null) {
    passwords.update((current) => {
      const next = { ...current };
      if (value === null) delete next[id];
      else next[id] = value;
      return next;
    });
  }

  async function rememberPassword(id: string, password: string, remember: boolean) {
    if (remember) await saveSecret(secretAccount(id), password);
    else await deleteSecret(secretAccount(id));
  }

  async function activate(id: string, nextClient: SubsonicClient) {
    batch(() => {
      client.set(nextClient);
      activeId.set(id);
      startupError.set(null);
    });
    await writeSetting("activeServerId", id);
  }

  async function addServer(input: ServerInput): Promise<ServerConfig> {
    const url = normalizeUrl(input.url);
    const candidate: ServerConfig = {
      id: createId(),
      name: defaultName(input.name, url, input.username),
      url,
      username: input.username.trim(),
      savePassword: input.savePassword,
      createdAt: Date.now(),
    };

    const probe = buildClient(candidate, input.password);
    await probe.ping();

    setPasswordFor(candidate.id, input.password);
    await rememberPassword(candidate.id, input.password, candidate.savePassword);
    await persistServers([...servers(), candidate]);
    await activate(candidate.id, probe);
    return candidate;
  }

  async function updateServer(id: string, input: ServerInput): Promise<ServerConfig> {
    const existing = servers().find((server) => server.id === id);
    if (!existing) throw new Error("unknown-server");

    const url = normalizeUrl(input.url);
    const next: ServerConfig = {
      ...existing,
      name: defaultName(input.name, url, input.username),
      url,
      username: input.username.trim(),
      savePassword: input.savePassword,
    };

    const probe = buildClient(next, input.password);
    await probe.ping();

    await persistServers(servers().map((server) => (server.id === id ? next : server)));
    setPasswordFor(id, input.password);
    await rememberPassword(id, input.password, next.savePassword);
    if (activeId() === id) await activate(id, probe);
    return next;
  }

  async function removeServer(id: string): Promise<void> {
    await deleteSecret(secretAccount(id));
    await persistServers(servers().filter((server) => server.id !== id));
    setPasswordFor(id, null);
    if (activeId() === id) {
      batch(() => {
        client.set(null);
        activeId.set(null);
      });
      await writeSetting("activeServerId", null);
    }
  }

  function connect(id: string): Promise<ConnectResult> {
    return track(connectNow(id));
  }

  async function connectNow(id: string): Promise<ConnectResult> {
    const server = servers().find((item) => item.id === id);
    if (!server) return "need-password";
    const password = passwords()[id];
    if (!password) return "need-password";

    connectingId.set(id);
    startupError.set(null);
    try {
      const probe = buildClient(server, password);
      await probe.ping();
      if (connectingId() === id && servers().includes(server)) {
        await activate(id, probe);
      }
      return "connected";
    } catch (error) {
      console.error("Failed to connect", error);
      startupError.set(subsonicErrorKey(error));
      throw error;
    } finally {
      connectingId.set(null);
    }
  }

  function connectWithPassword(id: string, password: string, remember: boolean): Promise<void> {
    return track(connectWithPasswordNow(id, password, remember));
  }

  async function connectWithPasswordNow(id: string, password: string, remember: boolean) {
    const server = servers().find((item) => item.id === id);
    if (!server) throw new Error("unknown-server");

    connectingId.set(id);
    startupError.set(null);
    try {
      const probe = buildClient(server, password);
      await probe.ping();

      setPasswordFor(id, password);
      await rememberPassword(id, password, remember);
      if (server.savePassword !== remember) {
        const next = { ...server, savePassword: remember };
        await persistServers(servers().map((item) => (item.id === id ? next : item)));
      }
      await activate(id, probe);
    } catch (error) {
      startupError.set(subsonicErrorKey(error));
      throw error;
    } finally {
      connectingId.set(null);
    }
  }

  async function disconnect(): Promise<void> {
    batch(() => {
      client.set(null);
      activeId.set(null);
    });
    await writeSetting("activeServerId", null);
  }

  function reconnect() {
    const id = activeId();
    if (id && passwords()[id] && !client() && !connectingId()) {
      // Untracked: an effect may call this, and connecting writes signals as it starts.
      untracked(() => void connect(id).catch(() => undefined));
    }
  }

  async function whenConnected(): Promise<SubsonicClient | null> {
    if (!client()) reconnect();
    while (attempt) {
      const pending = attempt;
      await pending.catch(() => undefined);
      if (attempt === pending) break;
    }
    return client();
  }

  async function init() {
    const [storedServers, lastActive] = await Promise.all([
      readSetting<ServerConfig[]>("servers", []),
      readSetting<string | null>("activeServerId", null),
    ]);
    const list = Array.isArray(storedServers) ? storedServers.filter(isServerConfig) : [];
    servers.set(list);

    const secrets: Record<string, string> = {};
    await Promise.all(
      list
        .filter((server) => server.savePassword)
        .map(async (server) => {
          const password = await getSecret(secretAccount(server.id));
          if (password) secrets[server.id] = password;
        }),
    );
    passwords.set(secrets);

    if (lastActive && list.some((server) => server.id === lastActive)) {
      activeId.set(lastActive);
      if (secrets[lastActive]) void connect(lastActive).catch(() => undefined);
    }
    ready.set(true);
  }

  return {
    servers,
    activeId,
    activeServer,
    client,
    passwords,
    ready,
    connectingId,
    startupError,
    clearStartupError: () => startupError.set(null),
    init,
    addServer,
    updateServer,
    removeServer,
    connect,
    connectWithPassword,
    disconnect,
    reconnect,
    whenConnected,
  };
}

let shared: ServersStore | undefined;

/** The app's servers store. */
export function useServers(): ServersStore {
  shared ??= createServersStore();
  return shared;
}
