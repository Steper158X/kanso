import { Scroll, signal, Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import { Button } from "./button";
import { Check } from "./controls";
import { t, type MessageKey } from "../i18n";
import { glassBarStyle, isGlass } from "../lib/glass";
import { normalizeServerUrl, SubsonicClient, subsonicErrorKey } from "../lib/subsonic";
import type { ServerConfig, ServerInput } from "../lib/types";
import { toast } from "../state/toasts";
import { Icon } from "./icon";

export interface ServerFormProps {
  initial?: ServerConfig;
  initialPassword?: string;
  variant?: "dialog";
  submitLabel?: string;
  onSubmit: (input: ServerInput) => Promise<void>;
  onCancel?: () => void;
}

function Field(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="gap-1">
      <Text class="text-sm font-medium text-foreground">{props.label}</Text>
      {props.children}
      <If when={props.hint}>
        <Text class="text-xs text-muted-foreground">{props.hint}</Text>
      </If>
    </View>
  );
}

const inputBase = "rounded-(--radius) border border-input bg-background px-3 text-base text-foreground placeholder:text-muted-foreground";

export function ServerForm(props: ServerFormProps) {
  const name = signal(props.initial?.name ?? "");
  const url = signal(props.initial?.url ?? "");
  const username = signal(props.initial?.username ?? "");
  const password = signal(props.initialPassword ?? "");
  const savePassword = signal(props.initial?.savePassword ?? true);
  const showPassword = signal(false);
  const error = signal<string | null>(null);
  const tested = signal(false);
  const busy = signal(false);
  const testing = signal(false);

  function validate(): boolean {
    tested.set(false);
    error.set(null);
    if (!url().trim()) {
      error.set(t("error.emptyUrl"));
      return false;
    }
    try {
      normalizeServerUrl(url());
    } catch {
      error.set(t("error.invalidUrl"));
      return false;
    }
    if (!username().trim() || !password()) {
      error.set(t("error.required"));
      return false;
    }
    return true;
  }

  function values(): ServerInput {
    return {
      name: name().trim(),
      url: normalizeServerUrl(url()),
      username: username().trim(),
      password: password(),
      savePassword: savePassword(),
    };
  }

  async function handleTest() {
    if (busy() || testing() || !validate()) return;
    testing.set(true);
    const enteredUrl = url();
    const { url: base, username: user, password: secret } = values();
    const stillCurrent = () => enteredUrl === url() && user === username().trim() && secret === password();
    try {
      await new SubsonicClient({ url: base, username: user, password: secret }).ping();
      if (props.variant === "dialog") {
        tested.set(stillCurrent());
      } else toast(t("toast.testSuccess"), undefined, "success");
    } catch (failure) {
      if (stillCurrent()) error.set(t(subsonicErrorKey(failure) as MessageKey));
    } finally {
      testing.set(false);
    }
  }

  async function handleSubmit() {
    if (busy() || testing() || !validate()) return;
    busy.set(true);
    try {
      await props.onSubmit(values());
    } catch (failure) {
      error.set(t(subsonicErrorKey(failure) as MessageKey));
    } finally {
      busy.set(false);
    }
  }

  const dialog = props.variant === "dialog";
  // The login page fits a phone-sized window whole, so its fields are a step lower.
  const height = dialog ? "h-11" : "h-10";
  const inputClass = `${height} ${inputBase}`;
  /** On the login page: a text button beside the check box, so Connect is the one big button. */
  const quickTest = (
    <Button
      testID="server-test"
      class="-mr-2 ml-auto min-h-9 shrink items-center justify-center rounded-(--radius) px-2 hover:bg-muted active:bg-muted disabled:opacity-50"
      disabled={busy() || testing()}
      busy={testing()}
      onPress={() => void handleTest()}
    >
      <Text class="text-sm text-muted-foreground">{t("action.testConnection")}</Text>
    </Button>
  );
  const fields = (
    <View class={dialog ? "gap-4" : "gap-3"}>
      <Field label={t("field.serverName")} hint={dialog ? t("field.serverNameHint") : undefined}>
        <Input
          testID="server-name"
          class={inputClass}
          value={name()}
          placeholder={t("field.serverNamePlaceholder")}
          autoCorrect={false}
          returnKeyType="next"
          onChange={(e) => name.set(e.value)}
        />
      </Field>
      <Field label={t("field.url")} hint={dialog ? t("field.urlHint") : undefined}>
        <Input
          testID="server-url"
          class={inputClass}
          value={url()}
          placeholder={t("field.urlPlaceholder")}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          onChange={(e) => {
            tested.set(false);
            url.set(e.value);
          }}
        />
      </Field>
      <Field label={t("field.username")}>
        <Input
          testID="server-username"
          class={inputClass}
          value={username()}
          placeholder={t("field.usernamePlaceholder")}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          returnKeyType="next"
          onChange={(e) => {
            tested.set(false);
            username.set(e.value);
          }}
        />
      </Field>
      <Field label={t("field.password")}>
        <View class="flex-row items-center gap-2">
          <Input
            testID="server-password"
            class={`${inputClass} flex-1`}
            value={password()}
            placeholder={t("field.passwordPlaceholder")}
            masked={!showPassword()}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            returnKeyType="go"
            onChange={(e) => {
              tested.set(false);
              password.set(e.value);
            }}
            onSubmit={() => void handleSubmit()}
          />
          <Button
            accessibilityLabel={t("field.password")}
            class={`${height} justify-center rounded-(--radius) px-3`}
            onPress={() => showPassword.update((value) => !value)}
          >
            <Icon name={showPassword() ? "EyeOff" : "Eye"} size={18} color="muted-foreground" />
          </Button>
        </View>
      </Field>
      <View class="min-h-9 flex-row items-center gap-2">
        <Check
          checked={savePassword()}
          accessibilityLabel={t("field.savePassword")}
          onChange={(checked) => savePassword.set(checked)}
        />
        <Text class="cursor-pointer text-sm text-foreground" onPress={() => savePassword.update((v) => !v)}>
          {t("field.savePassword")}
        </Text>
        {dialog ? undefined : quickTest}
      </View>
    </View>
  );

  const status = (
    <>
      <If when={error()}>
        <Text testID="server-error" class="rounded-(--radius) bg-destructive/10 px-3 py-2 text-sm text-destructive">{error()}</Text>
      </If>
      <If when={tested()}>
        <View class="flex-row items-center gap-2 rounded-(--radius) bg-muted px-3 py-2">
          <Icon name="CircleCheck" size={16} color="primary" />
          <Text testID="server-test-success" class="min-w-0 flex-1 text-sm text-foreground">{t("toast.testSuccess")}</Text>
        </View>
      </If>
    </>
  );
  const submit = (
    <Button
      testID="server-submit"
      class={`${dialog ? "min-h-10 px-3" : "h-11"} items-center justify-center rounded-(--radius) bg-primary active:bg-primary/90 disabled:opacity-50`}
      disabled={busy() || testing()}
      busy={busy()}
      onPress={() => void handleSubmit()}
    >
      <Text class="text-sm font-semibold text-primary-foreground">
        {busy() ? t("action.saving") : (props.submitLabel ?? t("action.save"))}
      </Text>
    </Button>
  );
  const testConnection = (
    <Button
      testID="server-test"
      class="min-h-10 items-center justify-center rounded-(--radius) border border-input px-3 hover:bg-muted active:bg-muted disabled:opacity-50"
      disabled={busy() || testing()}
      busy={testing()}
      onPress={() => void handleTest()}
    >
      <Text class="text-sm text-foreground">{t("action.testConnection")}</Text>
    </Button>
  );
  const cancel = (
    <If when={props.onCancel}>
      <Button testID="server-cancel" class="min-h-10 items-center justify-center rounded-(--radius) px-3 hover:bg-muted active:bg-muted" onPress={() => props.onCancel?.()}>
        <Text class="text-sm text-muted-foreground">{t("action.cancel")}</Text>
      </Button>
    </If>
  );

  if (dialog) {
    return (
      <>
        <Scroll class="min-h-0 flex-1" contentClass="px-5 py-4">{fields}</Scroll>
        <View class={`shrink-0 gap-3 border-t border-border px-4 py-3 ${isGlass() ? "" : "bg-popover"}`} style={glassBarStyle()}>
          {status}
          <View class="flex-row flex-wrap justify-end gap-2">
            {cancel}{testConnection}{submit}
          </View>
        </View>
      </>
    );
  }

  return (
    <View class="gap-3">
      {fields}{status}
      {submit}
    </View>
  );
}
