declare global {
  var Logs:
    (new (moduleName: string) => (...args: unknown[]) => void) | undefined;
}

export const log = globalThis.Logs
  ? new globalThis.Logs("qwqnt-nudge")
  : (...args: unknown[]) => console.log("[qwqnt-nudge]", ...args);

export function normalizeUin(value: unknown) {
  const uin = String(value);
  return /^[1-9]\d*$/.test(uin) ? uin : "";
}
