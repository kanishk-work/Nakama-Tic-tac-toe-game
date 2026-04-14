declare namespace nkruntime {
  type Context = {
    userId: string;
    username: string;
  };

  type Presence = {
    userId: string;
    username: string;
  };

  type MatchDataMessage = {
    opCode: number;
    data: Uint8Array;
    sender: Presence;
  };

  type Match = {
    matchInit: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      params: Record<string, unknown>,
    ) => { state: unknown; tickRate: number; label: string };
    matchJoinAttempt: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      dispatcher: MatchDispatcher,
      tick: number,
      state: any,
      presence: Presence,
      metadata: Record<string, unknown>,
    ) => { state: any; accept: boolean; rejectMessage?: string };
    matchJoin: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      dispatcher: MatchDispatcher,
      tick: number,
      state: any,
      presences: Presence[],
    ) => { state: any };
    matchLeave: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      dispatcher: MatchDispatcher,
      tick: number,
      state: any,
      presences: Presence[],
    ) => { state: any };
    matchLoop: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      dispatcher: MatchDispatcher,
      tick: number,
      state: any,
      messages: MatchDataMessage[],
    ) => { state: any };
    matchTerminate: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      dispatcher: MatchDispatcher,
      tick: number,
      state: any,
      graceSeconds: number,
    ) => { state: any };
    matchSignal: (
      ctx: Context,
      logger: Logger,
      nk: Nakama,
      dispatcher: MatchDispatcher,
      tick: number,
      state: any,
      data: string,
    ) => { state: any; data?: string };
  };

  type MatchListEntry = {
    matchId: string;
    size: number;
    label: string;
  };

  interface MatchDispatcher {
    broadcastMessage(opCode: number, data: string, presences?: Presence[]): void;
    matchLabelUpdate(label: string): void;
  }

  interface Logger {
    info(message: string, ...args: unknown[]): void;
  }

  interface Nakama {
    matchCreate(module: string, params: Record<string, unknown>): string;
    matchList(
      limit: number,
      authoritative: boolean,
      label: string,
      minSize: number,
      maxSize: number,
      query: string,
    ): MatchListEntry[];
  }

  interface Initializer {
    registerMatch(name: string, match: Match): void;
    registerRpc(
      id: string,
      fn: (ctx: Context, logger: Logger, nk: Nakama, payload: string) => string,
    ): void;
  }

  type InitModule = (
    ctx: Context,
    logger: Logger,
    nk: Nakama,
    initializer: Initializer,
  ) => void;

  function binaryToString(value: Uint8Array): string;
}
