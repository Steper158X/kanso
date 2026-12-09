import { Button as BaseButton, type ButtonProps } from "nsh/base";

/** All app buttons show a pointing hand only while enabled. */
export function Button(props: ButtonProps) {
  return <BaseButton {...props} class={`cursor-pointer disabled:cursor-default ${props.class ?? ""}`} />;
}
