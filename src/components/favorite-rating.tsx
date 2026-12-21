import { effect, signal, untracked, View } from "nsh";
import { t, type MessageKey } from "../i18n";
import { SubsonicError, subsonicErrorKey } from "../lib/subsonic";
import { useServers } from "../state/servers";
import { toast } from "../state/toasts";
import { Button } from "./button";
import { Icon } from "./icon";

export function showError(error: unknown) {
  toast(t(subsonicErrorKey(error) as MessageKey), undefined, "error");
}

/**
 * True when the server answered and said no (an unknown id, a missing
 * method, an HTTP error), as opposed to not being reached or not logging in.
 */
export function rejectedByServer(error: unknown): boolean {
  return error instanceof SubsonicError && error.code !== -3 && error.code !== 40;
}

/** The connected server's client; throws (as unreachable) when there is none. */
export function useConnectedClient() {
  const servers = useServers();
  return () => {
    const client = servers.client();
    if (!client) throw new SubsonicError(-3, "Not connected");
    return client;
  };
}

/** "artist:<server id>" for each server that refused to rate that kind of item this session. */
const ratingRefused = signal<ReadonlySet<string>>(new Set());
const refusedKey = (kind: string) => `${kind}:${useServers().activeId() ?? ""}`;

/** Whether the connected server refused to rate `kind` (such as "artist") earlier this session. */
export const ratingRefusedFor = (kind: string) => ratingRefused().has(refusedKey(kind));

/** Hides ratings of `kind` on the connected server for the rest of the session. */
export function markRatingRefused(kind: string) {
  ratingRefused.set(new Set([...ratingRefused(), refusedKey(kind)]));
}

/**
 * A heart that stars or unstars something on the server. It changes at once
 * and turns back, with an error toast, if the server call fails.
 */
export function FavoriteButton(props: {
  testID?: string;
  starred: boolean;
  onChange: (starred: boolean) => Promise<void>;
  size?: number;
}) {
  const starred = signal(props.starred);
  // Follows the owner when it changes the value (another control starred the same item).
  effect(() => {
    const value = props.starred;
    untracked(() => starred.set(value));
  });
  async function toggle() {
    const next = !starred();
    starred.set(next);
    try {
      await props.onChange(next);
    } catch (error) {
      starred.set(!next);
      showError(error);
    }
  }
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={t(starred() ? "action.unlike" : "action.like")}
      selected={starred()}
      class="size-9 items-center justify-center rounded-full hover:bg-muted/70 active:bg-muted"
      onPress={() => void toggle()}
    >
      <Icon name="Heart" size={props.size ?? 18} filled={starred()} color={starred() ? "primary" : "foreground"} />
    </Button>
  );
}

/**
 * 1–5 stars; pressing the current rating clears it. Changes at once and turns
 * back if the server call fails. With `refusedKind`, a server that refuses
 * the rating hides the stars for that kind of item for the rest of the session
 * instead of showing an error each time.
 */
export function RatingStars(props: {
  testID?: string;
  /** Names the group of stars for screen readers. */
  label?: string;
  rating: number;
  onRate: (rating: number) => Promise<void>;
  refusedKind?: string;
  size?: number;
}) {
  const rating = signal(props.rating);
  effect(() => {
    const value = props.rating;
    untracked(() => rating.set(value));
  });
  const hover = signal(0);
  const hidden = () => !!props.refusedKind && ratingRefusedFor(props.refusedKind);

  async function rate(value: number) {
    const previous = rating();
    const next = value === previous ? 0 : value;
    rating.set(next);
    try {
      await props.onRate(next);
    } catch (error) {
      rating.set(previous);
      if (props.refusedKind && rejectedByServer(error)) {
        markRatingRefused(props.refusedKind);
      } else {
        showError(error);
      }
    }
  }

  return (
    <If when={!hidden()}>
      <View testID={props.testID} accessibilityLabel={props.label} class="flex-row items-center" onMouseLeave={() => hover.set(0)}>
        <Each of={[1, 2, 3, 4, 5]}>
          {(value) => (
            <Button
              testID={props.testID ? `${props.testID}-${value()}` : undefined}
              accessibilityLabel={value() === 1 ? t("rating.oneStar") : t("rating.stars", { count: value() })}
              selected={value() === rating()}
              class="p-0.5"
              onMouseEnter={() => hover.set(value())}
              onPress={() => void rate(value())}
            >
              <Icon
                name="Star"
                size={props.size ?? 17}
                filled={value() <= (hover() || rating())}
                color={value() <= (hover() || rating()) ? "primary" : "muted-foreground"}
              />
            </Button>
          )}
        </Each>
      </View>
    </If>
  );
}
