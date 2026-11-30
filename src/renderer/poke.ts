import type { PokeRequest } from "../shared/types";
import { normalizeUin } from "../shared/utils";

interface Peer {
  chatType?: number;
  peerUid?: string;
  peerUin?: unknown;
}

interface MsgRecord extends Peer {
  msgId: string;
  msgSeq: string;
  elements: unknown[];
  senderUin?: unknown;
  sendType?: number;
  peer?: Peer;
  sender?: { uin?: unknown };
}

interface AioData extends Peer {
  type?: number;
  aioType?: number;
  peer?: Peer;
  contact?: { chatType?: number };
  header?: Peer & {
    type?: number;
    uin?: unknown;
    uid?: string;
    peer?: Peer;
    contact?: { chatType?: number };
  };
}

const vueInstances = (el: Element) => {
  const node = el as HTMLElement & { __vueParentComponent?: unknown };
  return [
    ...new Set([...(node.__VUE__ ?? []), node.__vueParentComponent]),
  ].filter(Boolean);
};

function probe(el: Element, paths: string[]) {
  for (const instance of vueInstances(el))
    for (const path of paths)
      for (const root of ["proxy", "ctx"])
        try {
          const value = [root, ...path.split(".")].reduce<unknown>(
            (obj, key) => (obj as Record<string, unknown> | undefined)?.[key],
            instance,
          );
          if (value != null) return value;
        } catch {}
  return undefined;
}

function findRecord(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): MsgRecord | undefined {
  if (!value || typeof value !== "object" || depth > 4 || seen.has(value))
    return undefined;
  seen.add(value);
  const record = value as MsgRecord;
  if (
    typeof record.msgId === "string" &&
    typeof record.msgSeq === "string" &&
    Array.isArray(record.elements)
  )
    return record;
  for (const key of [
    "props",
    "setupState",
    "ctx",
    "proxy",
    "msgRecord",
    "message",
    "record",
    "msg",
  ])
    try {
      const found = findRecord(
        (value as Record<string, unknown>)[key],
        depth + 1,
        seen,
      );
      if (found) return found;
    } catch {}
  return undefined;
}

function findMsgRecord(el: Element) {
  const candidates: Element[] = [];
  for (
    let node: Element | null = el;
    node && node !== document.body;
    node = node.parentElement
  )
    candidates.push(node);
  const container = el.closest(".ml-item, .message, [id]");
  if (container)
    candidates.push(...[...container.querySelectorAll("*")].slice(0, 80));
  for (const candidate of candidates)
    for (const instance of vueInstances(candidate)) {
      const record = findRecord(instance);
      if (record) return record;
    }
  return undefined;
}

export function resolvePokeTarget(ev: Event) {
  for (const avatar of ev.composedPath()) {
    if (
      !(avatar instanceof Element) ||
      !avatar.matches("[class*=avatar i], [data-testid*=avatar i]")
    )
      continue;
    const record = findMsgRecord(avatar);
    if (!record) continue;

    const aioEl =
      document.querySelector(".aio.vue-component") ??
      document.querySelector(".aio");
    const aio = (aioEl && probe(aioEl, ["commonAioStore.curAioData"])) as
      AioData | undefined;
    const header = aio?.header;
    const chatTypes = [
      aio?.chatType,
      aio?.type,
      aio?.aioType,
      aio?.peer?.chatType,
      aio?.contact?.chatType,
      header?.chatType,
      header?.type,
      header?.peer?.chatType,
      header?.contact?.chatType,
      record.chatType,
      record.peer?.chatType,
    ]
      .map(Number)
      .filter((type) => type > 0);
    if (
      chatTypes.some((type) =>
        [99, 100, 101, 102, 103, 111, 117, 119].includes(type),
      )
    )
      return "suppress" as const;

    const peerUid =
      record.peerUid ??
      record.peer?.peerUid ??
      aio?.peerUid ??
      aio?.peer?.peerUid ??
      header?.peerUid ??
      header?.uid ??
      "";
    const peerUin =
      [
        record.peerUin,
        record.peer?.peerUin,
        record.peerUid,
        aio?.peerUin,
        aio?.peer?.peerUin,
        header?.uin,
        header?.peerUin,
        header?.uid,
        header?.peerUid,
      ]
        .map(normalizeUin)
        .find(Boolean) ?? "";
    const senderUin = normalizeUin(record.senderUin ?? record.sender?.uin);

    let payload: PokeRequest | undefined;
    if (chatTypes[0] === 2) {
      const groupCode = peerUin || peerUid;
      const targetUin =
        senderUin ||
        (Number(record.sendType) === 1 && aioEl
          ? normalizeUin(
              probe(aioEl, [
                "selfUin",
                "authData.uin",
                "commonAioStore.authData.uin",
              ]),
            )
          : "");
      if (groupCode && targetUin)
        payload = { chatType: 2, peerUid: groupCode, targetUin };
    } else if (chatTypes[0] === 1 && (senderUin || peerUin))
      payload = { chatType: 1, peerUid, targetUin: senderUin || peerUin };
    return payload && { avatar, payload };
  }
  return undefined;
}
