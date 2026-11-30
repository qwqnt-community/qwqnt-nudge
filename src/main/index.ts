import { ipcMain, webContents } from "electron";
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { formatWithOptions } from "node:util";
import type {
  ConfigPatch,
  NudgeConfig,
  NudgeResult,
  PokeRequest,
} from "../shared/types";
import { log as baseLog, normalizeUin } from "../shared/utils";

interface GrayTip {
  busiId?: unknown;
  jsonStr?: string;
  xmlToJsonParam?: { templParam?: unknown };
}

interface RawMessage {
  msgId?: string;
  chatType?: number;
  peerUid?: string;
  peerUin?: unknown;
  elements: { grayTipElement?: { jsonGrayTipElement?: GrayTip } }[];
}

const logPath = join(qwqnt.framework.paths.data, "qwqnt-nudge", "debug.log");
mkdirSync(dirname(logPath), { recursive: true });
const logFile = createWriteStream(logPath, {
  flags:
    (statSync(logPath, { throwIfNoEntry: false })?.size ?? 0) > 1 << 20
      ? "w"
      : "a",
}).on("error", (e) => baseLog("debug.log unavailable:", e));

function log(...args: unknown[]) {
  baseLog(...args);
  if (logFile.writable)
    logFile.write(
      `[${new Date().toTimeString().slice(0, 8)}] ${formatWithOptions({ breakLength: Infinity }, ...args)}\n`,
    );
}

const DEFAULT_CONFIG: NudgeConfig = {
  autoPokeBack: {
    enabled: true,
    groupEnabled: false,
    cooldown: 3000,
    maxConsecutive: 5,
  },
  doubleClickPoke: { enabled: true },
  listMode: "blacklist",
  groupList: [],
  userList: [],
};

const bool = (value: unknown, fallback: boolean) =>
  typeof value === "boolean" ? value : fallback;
const nonNegative = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
const idList = (value: unknown, fallback: string[]) =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string" && id !== "")
    : fallback;

function mergeConfig(
  base: NudgeConfig,
  patch?: ConfigPatch | null,
): NudgeConfig {
  const {
    autoPokeBack: auto,
    doubleClickPoke,
    listMode,
    groupList,
    userList,
  }: ConfigPatch = patch ?? {};
  return {
    autoPokeBack: {
      enabled: bool(auto?.enabled, base.autoPokeBack.enabled),
      groupEnabled: bool(auto?.groupEnabled, base.autoPokeBack.groupEnabled),
      cooldown: nonNegative(auto?.cooldown, base.autoPokeBack.cooldown),
      maxConsecutive: nonNegative(
        auto?.maxConsecutive,
        base.autoPokeBack.maxConsecutive,
      ),
    },
    doubleClickPoke: {
      enabled: bool(doubleClickPoke?.enabled, base.doubleClickPoke.enabled),
    },
    listMode:
      listMode === "blacklist" || listMode === "whitelist"
        ? listMode
        : base.listMode,
    groupList: idList(groupList, base.groupList),
    userList: idList(userList, base.userList),
  };
}

let config = mergeConfig(
  DEFAULT_CONFIG,
  PluginSettings.main.readConfig<ConfigPatch>("qwqnt-nudge", DEFAULT_CONFIG),
);
PluginSettings.main.writeConfig("qwqnt-nudge", config);

ipcMain.handle("nudge:get-config", () => config);
ipcMain.on("nudge:set-config", (_, patch?: ConfigPatch) => {
  config = mergeConfig(config, patch);
  PluginSettings.main.writeConfig("qwqnt-nudge", config);
  for (const wc of webContents.getAllWebContents())
    if (!wc.isDestroyed()) wc.send("nudge:config-changed", config);
});
ipcMain.handle(
  "nudge:send",
  (event, { chatType, peerUid, targetUin }: PokeRequest) =>
    sendNudge(event.sender.id, chatType, peerUid, targetUin),
);

function invokeNt<T>(
  wcId: number,
  eventName: string,
  cmdName: string,
  payload: unknown,
) {
  const wc = webContents.fromId(wcId);
  const listeners = ipcMain.listeners(`RM_IPCFROM_RENDERER${wcId}`);
  if (!wc || !listeners.length)
    return Promise.reject(new Error(`${cmdName}: NT IPC unavailable`));
  const callbackId = randomUUID();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`${cmdName}: timed out`));
    }, 3000);
    const unsubscribe = IpcInterceptor.interceptIpcSend(
      (
        channel: string,
        info: { callbackId?: string } | undefined,
        result: T,
      ) => {
        if (
          channel !== `RM_IPCFROM_MAIN${wcId}` ||
          info?.callbackId !== callbackId
        )
          return { action: "pass" };
        clearTimeout(timer);
        unsubscribe();
        resolve(result);
        return { action: "block" };
      },
    );
    const event = { sender: wc, reply: wc.send.bind(wc) };
    for (const listener of listeners)
      try {
        listener(
          event,
          { peerId: wcId, callbackId, type: "request", eventName },
          { cmdName, cmdType: "invoke", payload },
        );
      } catch (e) {
        log(`${cmdName}: NT listener threw`, e);
      }
  });
}

function sendNudge(
  wcId: number,
  chatType: number,
  peerUid: string,
  targetUin: string,
  targetUid?: string,
) {
  return invokeNt<NudgeResult>(
    wcId,
    "ntApi",
    "nodeIKernelMsgService/sendNudge",
    [
      {
        peer: { chatType, peerUid, guildId: "" },
        chatUin: chatType === 2 ? peerUid : targetUin,
        ...(targetUin ? { targetUin } : { targetUid }),
      },
      null,
    ],
  );
}

const lookup = (source: unknown, key: string) =>
  source instanceof Map
    ? source.get(key)
    : (source as Record<string, unknown> | null | undefined)?.[key];

function* findMessages(value: unknown, depth = 0): Generator<RawMessage> {
  if (!value || typeof value !== "object" || depth > 4) return;
  if (
    "elements" in value &&
    Array.isArray(value.elements) &&
    "peerUid" in value
  )
    yield value as RawMessage;
  else
    for (const child of Object.values(value))
      yield* findMessages(child, depth + 1);
}

const seenPokes = new Set<string>();
const lastPokeBackBy = new Map<string, number>();
let lastPokeBackAt = 0;
let streak = 0;
let selfUid = "";

async function handlePoke(wcId: number, msg: RawMessage, tip: GrayTip) {
  let uids: string[] = [];
  try {
    uids = JSON.parse(tip.jsonStr ?? "").items.flatMap(
      (item?: { uid?: unknown }) => (item?.uid ? [String(item.uid)] : []),
    );
  } catch {}
  const [uid = "", targetUid = ""] = uids;
  const templParam = tip.xmlToJsonParam?.templParam;
  const uin = normalizeUin(lookup(templParam, "uin_str1"));
  const targetUin = normalizeUin(lookup(templParam, "uin_str2"));
  const { chatType, peerUid = "" } = msg;
  const peerUin = normalizeUin(msg.peerUin);
  const info = {
    chatType,
    peerUid,
    from: uid || uin,
    to: targetUid || targetUin,
  };
  const skip = (...reason: unknown[]) => log("poke skipped:", ...reason, info);

  if ((!uid && !uin) || !peerUid) return skip("unrecognized", tip.jsonStr);
  if (
    (!targetUid && !targetUin) ||
    (uid && uid === targetUid) ||
    (uin && uin === targetUin)
  )
    return skip("no other target");
  if (chatType === 1) {
    if (!(uid && uid === peerUid) && !(uin && uin === peerUin))
      return skip("not from peer");
  } else if (chatType !== 2) return skip("unsupported chat type");
  else if (!config.autoPokeBack.groupEnabled)
    return skip("group poke-back disabled");
  else if (!targetUid || targetUid !== selfUid) return skip("not aimed at me");

  const initiatorUin = uin || (chatType === 1 ? peerUin : "");
  const { listMode, groupList, userList, autoPokeBack } = config;
  const listed =
    chatType === 2
      ? groupList.includes(peerUid) || groupList.includes(peerUin)
      : userList.includes(initiatorUin) || userList.includes(uid);
  if (listMode === "blacklist" ? listed : !listed) return skip(listMode);

  const now = Date.now();
  const key = uid || uin;
  if (now - (lastPokeBackBy.get(key) ?? 0) < autoPokeBack.cooldown)
    return skip("cooldown");
  if (now - lastPokeBackAt > autoPokeBack.cooldown * 2) streak = 0;
  if (streak >= autoPokeBack.maxConsecutive) return skip("max consecutive");
  streak++;
  lastPokeBackAt = now;
  lastPokeBackBy.set(key, now);

  let resolvedUin = initiatorUin;
  if (!resolvedUin)
    for (const [cmdName, payload] of [
      ["nodeIKernelProfileService/getUinByUid", ["FriendsServiceImpl", [uid]]],
      ["nodeIKernelGroupService/getUinByUids", [[uid]]],
    ] as const) {
      const result = await invokeNt(wcId, "ntApi", cmdName, payload).catch(log);
      resolvedUin =
        normalizeUin(lookup(result, uid)) ||
        normalizeUin(lookup(lookup(result, "uins"), uid));
      if (resolvedUin) break;
      log(cmdName, "returned no uin:", result);
    }
  const result = await sendNudge(wcId, chatType, peerUid, resolvedUin, uid);
  log("poke-back", result?.result === 0 ? "sent" : "rejected", info, result);
}

IpcInterceptor.onIpcSendEvents(
  "nodeIKernelSessionListener/onSessionInitComplete",
  (_channel: string, _info: unknown, cmd?: { payload?: { uid?: string } }) => {
    selfUid = cmd?.payload?.uid ?? "";
    log("session uid:", selfUid);
  },
);

IpcInterceptor.onIpcSendEvents(
  [
    "onRecvMsg",
    "onMsgInfoListUpdate",
    "onMsgInfoListAdd",
    "onRecvActiveMsg",
    "onActiveMsgInfoUpdate",
    "onAddSendMsg",
    "onRecvS2CMsg",
    "onRecvSysMsg",
  ].map((name) => `nodeIKernelMsgListener/${name}`),
  (channel: string, _info: unknown, cmd?: { payload?: unknown }) => {
    const wcId = Number(channel.replace("RM_IPCFROM_MAIN", ""));
    if (!config.autoPokeBack.enabled || !wcId) return;
    for (const msg of findMessages(cmd?.payload)) {
      const tip = msg.elements
        .map((element) => element?.grayTipElement?.jsonGrayTipElement)
        .find((gray) => Number(gray?.busiId) === 1061);
      if (!tip || (msg.msgId && seenPokes.has(msg.msgId))) continue;
      if (msg.msgId) seenPokes.add(msg.msgId);
      if (seenPokes.size > 512)
        seenPokes.delete(seenPokes.values().next().value!);
      handlePoke(wcId, msg, tip).catch((e) => log("poke-back failed:", e));
    }
  },
);
