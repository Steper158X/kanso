import { platform } from "nsh";
import { expect, test } from "nsh/test";
import { DEFAULT_GLASS_BLUR, glassBlur, uiStyle } from "../state/settings";
import { glassMenuStyle } from "./glass";

test("menus have no glass style outside Liquid Glass", () => {
  uiStyle.set("standard", false);
  expect(glassMenuStyle()).toBeUndefined();
});

test("menus are frosted in Liquid Glass and solid when nothing blurs", () => {
  if (platform.os === "linux") return;
  uiStyle.set("glass", false);
  glassBlur.set(DEFAULT_GLASS_BLUR, false);
  const frosted = glassMenuStyle()!;
  expect(frosted.backdropFilter).toContain("blur(");
  expect(String(frosted.backgroundColor)).toContain("/");

  glassBlur.set(0, false);
  const solid = glassMenuStyle()!;
  expect(solid.backdropFilter).toBeUndefined();
  expect(String(solid.backgroundColor)).not.toContain("/");

  glassBlur.set(DEFAULT_GLASS_BLUR, false);
  uiStyle.set("standard", false);
});
