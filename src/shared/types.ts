export interface NudgeConfig {
  autoPokeBack: {
    enabled: boolean;
    groupEnabled: boolean;
    cooldown: number;
    maxConsecutive: number;
  };
  doubleClickPoke: { enabled: boolean };
  listMode: "blacklist" | "whitelist";
  groupList: string[];
  userList: string[];
}

export type ConfigPatch = {
  [K in keyof NudgeConfig]?: Partial<NudgeConfig[K]>;
};

export interface PokeRequest {
  chatType: number;
  peerUid: string;
  targetUin: string;
}

export type NudgeResult = { result?: number; errMsg?: string } | undefined;
