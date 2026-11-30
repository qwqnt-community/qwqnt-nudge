import type { NudgeAPI } from "../preload";
import type { PokeRequest } from "../shared/types";
import { log } from "../shared/utils";
import { resolvePokeTarget } from "./poke";

const stop = (ev: Event) => {
  ev.preventDefault();
  ev.stopImmediatePropagation();
};

export async function initDoubleClickPoke(api: NudgeAPI) {
  let { enabled } = (await api.getConfig()).doubleClickPoke;
  api.onConfigChange((config) => {
    enabled = config.doubleClickPoke.enabled;
  });

  let pending:
    { time: number; x: number; y: number; avatar: Element } | undefined;
  let suppressUntil = 0;
  const swallow = (ev: Event) => {
    stop(ev);
    suppressUntil = performance.now() + 650;
    pending = undefined;
  };
  const poke = (
    avatar: Element,
    { chatType, peerUid, targetUin }: PokeRequest,
  ) =>
    api
      .sendNudge(chatType, peerUid, targetUin)
      .then((result) => {
        if (result?.result !== 0) return log("poke rejected:", result);
        avatar.animate(
          {
            transform: [
              "none",
              "translateX(-5px) rotate(-5deg)",
              "translateX(5px) rotate(4deg)",
              "translateX(-4px) rotate(-3deg)",
              "translateX(4px) rotate(3deg)",
              "translateX(-2px) rotate(-2deg)",
              "translateX(2px) rotate(1deg)",
              "none",
            ],
            offset: [0, 0.14, 0.28, 0.42, 0.58, 0.72, 0.86, 1],
            easing: "cubic-bezier(.36,.07,.19,.97)",
          },
          460,
        );
      })
      .catch((e) => log("poke failed:", e));

  document.addEventListener(
    "pointerdown",
    (ev) => {
      const prev = pending;
      pending = undefined;
      if (!enabled || ev.button !== 0) return;
      const target = resolvePokeTarget(ev);
      if (!target) return;
      swallow(ev);
      if (target === "suppress") return;
      const { avatar, payload } = target;
      const time = performance.now();
      if (
        prev?.avatar === avatar &&
        time - prev.time <= 480 &&
        Math.hypot(ev.clientX - prev.x, ev.clientY - prev.y) <= 20
      )
        return void poke(avatar, payload);
      pending = { time, x: ev.clientX, y: ev.clientY, avatar };
    },
    true,
  );

  document.addEventListener(
    "click",
    (ev) => {
      if (performance.now() <= suppressUntil) stop(ev);
    },
    true,
  );

  document.addEventListener(
    "dblclick",
    (ev) => {
      if (!enabled || ev.button !== 0) return;
      if (performance.now() <= suppressUntil) return stop(ev);
      const target = resolvePokeTarget(ev);
      if (!target) return;
      swallow(ev);
      if (target !== "suppress") void poke(target.avatar, target.payload);
    },
    true,
  );
}
