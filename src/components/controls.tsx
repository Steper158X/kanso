import { type JSX } from "nsh";
import { Checkbox, Slider, Switch } from "nsh/base";
import { Icon } from "./icon";

/** nsh's switch leaves its look to the app: a shadcn-style track and thumb. */
export function Toggle(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  accessibilityLabel?: string;
  testID?: string;
  disabled?: boolean;
}) {
  return (
    <Switch
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      hitSlop={8}
      class="h-6 w-11 cursor-pointer disabled:cursor-default"
      trackClass="h-6 w-11 rounded-full bg-input p-0.5 checked:bg-primary disabled:opacity-50"
      thumbClass="size-5 rounded-full bg-background shadow-sm transition-transform checked:translate-x-5"
      onChange={({ checked }) => props.onChange(checked)}
    />
  );
}

/** nsh's checkbox, drawn: a rounded box with a check mark. */
export function Check(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  accessibilityLabel?: string;
  testID?: string;
  children?: JSX.Element;
}) {
  return (
    <Checkbox
      testID={props.testID}
      checked={props.checked}
      accessibilityLabel={props.accessibilityLabel}
      hitSlop={8}
      class="size-5 cursor-pointer items-center justify-center rounded border border-input checked:border-primary checked:bg-primary"
      indicator={<Icon name="Check" size={14} color="primary-foreground" />}
      onChange={({ checked }) => props.onChange(checked)}
    >
      {props.children}
    </Checkbox>
  );
}

/** nsh's slider, drawn: a thin rail, the filled range and a round thumb. */
export function RangeSlider(props: {
  value: number;
  min?: number;
  max: number;
  step?: number;
  disabled?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  onChange?: (value: number) => void;
  onChangeEnd?: (value: number) => void;
}) {
  return (
    <Slider
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      min={props.min ?? 0}
      max={props.max}
      step={props.step}
      disabled={props.disabled}
      value={props.value}
      class={props.class}
      trackClass={props.compact ? "h-5 cursor-pointer justify-center" : "h-6 cursor-pointer justify-center"}
      indicatorClass={props.compact ? "h-1 rounded-full bg-muted" : "h-1.5 rounded-full bg-muted"}
      rangeClass="rounded-full bg-primary"
      thumbClass={
        props.compact
          ? "size-3.5 cursor-pointer rounded-full border-2 border-primary bg-background shadow-sm active:scale-110"
          : "size-4 cursor-pointer rounded-full border-2 border-primary bg-background shadow-sm active:scale-110"
      }
      onChange={(event) => props.onChange?.(event.value as number)}
      onChangeEnd={(event) => props.onChangeEnd?.(event.value as number)}
    />
  );
}
