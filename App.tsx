import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { App, integratedTitleBar } from "./src/app";

const PHONE_SIZE = { width: 360, height: 640 };

mount(() => (
  <Window id="main" title="Kanso" minSize={PHONE_SIZE} titleBar={integratedTitleBar}>
    <App />
  </Window>
));
