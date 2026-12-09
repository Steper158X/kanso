import { signal } from "nsh";
import { SEARCH_PAGE_SIZE, type SearchCategory, type SubsonicClient } from "./subsonic";
import type { SearchResult } from "./types";

type Items = { [K in SearchCategory]: SearchResult[K][number] };
type RawResults = { [K in SearchCategory]: Items[K][] };

type PageRequest =
  | { status: "ready" | "loading" | "done" }
  | { status: "error"; error: unknown };

export type Page<T> = PageRequest & {
  items: T[];
  offset: number;
  /** The last request came back short of a full page: likely the end, maybe a server cap. */
  short?: boolean;
};
type Pages = { [K in SearchCategory]: Page<Items[K]> };
export type SearchScope = { client: Pick<SubsonicClient, "search3">; term: string };
export type SearchState =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; pages: Pages };

function appendPage<T extends { id: string }>(
  page: Pick<Page<T>, "items" | "offset">,
  raw: T[],
): Page<T> {
  const seen = new Set(page.items.map(({ id }) => id));
  const items = page.items.slice();
  for (const item of raw) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return {
    items,
    offset: page.offset + raw.length,
    short: raw.length < SEARCH_PAGE_SIZE,
    // A short page can be a server cap. No new IDs also catches ignored offsets.
    status: items.length > page.items.length ? "ready" : "done",
  };
}

/**
 * Paged search3 results per category. StepUnder fed it a Solid accessor; here
 * the owner calls `setScope` (from an `effect` in a component, typically) and
 * `dispose` when it goes away, so it also runs outside any component.
 */
export function createSearchPagination(initialScope?: SearchScope) {
  const scope = signal<SearchScope | undefined>(undefined);
  const result = signal<{ scope: SearchScope; state: SearchState } | undefined>(undefined);
  const state = (): SearchState | undefined => {
    const current = result();
    return current?.scope === scope() ? current?.state : undefined;
  };
  let disposed = false;

  async function initial(current: SearchScope) {
    result.set({ scope: current, state: { status: "loading" } });
    const empty = { items: [], offset: 0 };
    try {
      const raw = await current.client.search3(current.term);
      if (disposed || scope() !== current) return;
      result.set({
        scope: current,
        state: {
          status: "ready",
          pages: {
            songs: appendPage(empty, raw.songs),
            albums: appendPage(empty, raw.albums),
            artists: appendPage(empty, raw.artists),
          },
        },
      });
    } catch (error) {
      if (disposed || scope() !== current) return;
      result.set({ scope: current, state: { status: "error", error } });
    }
  }

  /** Searches `next` (a new object for a new search), or clears with `undefined`. */
  function setScope(next: SearchScope | undefined) {
    if (next === scope()) return;
    scope.set(next);
    if (next) void initial(next);
    else result.set(undefined);
  }

  function retry() {
    const current = scope();
    if (current && state()?.status === "error") return initial(current);
  }

  async function loadMore<K extends SearchCategory>(category: K) {
    const current = scope();
    const value = state();
    if (!current || value?.status !== "ready") return;
    const page = value.pages[category];
    if (page.status !== "ready" && page.status !== "error") return;

    const update = (next: Page<Items[K]>) => {
      if (disposed || scope() !== current) return;
      const latest = state();
      if (latest?.status !== "ready") return;
      result.set({
        scope: current,
        state: { status: "ready", pages: { ...latest.pages, [category]: next } },
      });
    };

    const { items, offset, short } = page;
    update({ items, offset, short, status: "loading" });
    try {
      const raw: RawResults = await current.client.search3(current.term, {
        [category]: { count: SEARCH_PAGE_SIZE, offset },
      });
      update(appendPage(page, raw[category]));
    } catch (error) {
      update({ items, offset, short, status: "error", error });
    }
  }

  function dispose() {
    disposed = true;
  }

  if (initialScope) setScope(initialScope);
  return { state, scope, setScope, retry, loadMore, dispose };
}
