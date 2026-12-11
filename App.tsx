import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { App, integratedTitleBar } from "./src/app";

// The smallest it goes: the phone layout still fits.
const PHONE_SIZE = { width: 360, height: 640 };
// The first launch on a computer: wide enough for the sidebar layout.
const DESKTOP_SIZE = { width: 1200, height: 780 };

mount(() => (
  <Window
    id="main"
    title="Kanso"
    minSize={PHONE_SIZE}
    defaultSize={DESKTOP_SIZE}
    defaultPosition="center"
    restoreBounds
    titleBar={integratedTitleBar}
  >
    <App />
  </Window>
));
