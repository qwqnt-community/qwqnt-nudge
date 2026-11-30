import { contextBridge, ipcRenderer } from "electron";
import type {
  ConfigPatch,
  NudgeConfig,
  NudgeResult,
  PokeRequest,
} from "../shared/types";

const api = {
  getConfig: (): Promise<NudgeConfig> => ipcRenderer.invoke("nudge:get-config"),
  setConfig: (patch: ConfigPatch) =>
    ipcRenderer.send("nudge:set-config", patch),
  onConfigChange: (callback: (config: NudgeConfig) => void) => {
    ipcRenderer.on("nudge:config-changed", (_, config: NudgeConfig) =>
      callback(config),
    );
  },
  sendNudge: (
    chatType: number,
    peerUid: string,
    targetUin: string,
  ): Promise<NudgeResult> =>
    ipcRenderer.invoke("nudge:send", {
      chatType,
      peerUid,
      targetUin,
    } satisfies PokeRequest),
};

contextBridge.exposeInMainWorld("nudgeDebug", api);

export type NudgeAPI = typeof api;

declare global {
  interface Window {
    nudgeDebug?: NudgeAPI;
  }
}
