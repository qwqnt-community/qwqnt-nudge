import type { NudgeAPI } from "../preload";
import { log } from "../shared/utils";
import { initDoubleClickPoke } from "./double-click";
import { renderSettings } from "./settings";

const api = new Promise<NudgeAPI>((resolve, reject) => {
  let tries = 0;
  const poll = () => {
    if (window.nudgeDebug) resolve(window.nudgeDebug);
    else if (++tries > 50) reject(new Error("nudgeDebug bridge not available"));
    else setTimeout(poll, 200);
  };
  poll();
});

RendererEvents.onSettingsWindowCreated(() =>
  api.then(renderSettings).catch((e) => log("settings failed:", e)),
);
api.then(initDoubleClickPoke).catch((e) => log("double-click poke failed:", e));
