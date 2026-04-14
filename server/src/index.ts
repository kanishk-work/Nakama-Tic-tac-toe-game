type PresenceState = {
  userId: string;
  username: string;
  mark: "X" | "O";
};

type MatchState = {
  board: Array<"" | "X" | "O">;
  players: Record<string, PresenceState>;
  playerOrder: string[];
  roomCode: string;
  currentTurn: "X" | "O";
  started: boolean;
  winner: "" | "X" | "O" | "DRAW";
  moveCount: number;
};

const RPC_OPCODES = {
  QUICK_MATCH: 1,
  CREATE_MATCH: 2,
};

const MATCH_OPCODES = {
  STATE: 1,
  MOVE: 2,
  ERROR: 3,
  MOVE_BASE: 100,
};

const MATCH_NAME = "tic_tac_toe_authoritative";

const createInitialState = (): MatchState => ({
  board: ["", "", "", "", "", "", "", "", ""],
  players: {},
  playerOrder: [],
  roomCode: "",
  currentTurn: "X",
  started: false,
  winner: "",
  moveCount: 0,
});

const makeLabel = (state: MatchState): string =>
  JSON.stringify({
    roomCode: state.roomCode,
    status: state.playerOrder.length < 2 ? "waiting" : "playing",
    players: state.playerOrder.length,
  });

const getWinner = (board: Array<"" | "X" | "O">): "" | "X" | "O" => {
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];

  for (const [a, b, c] of lines) {
    if (board[a] !== "" && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }

  return "";
};

const buildPublicState = (state: MatchState) => ({
  board: state.board,
  currentTurn: state.currentTurn,
  started: state.started,
  winner: state.winner,
  moveCount: state.moveCount,
  players: Object.values(state.players).map((p) => ({
    userId: p.userId,
    username: p.username,
    mark: p.mark,
  })),
});

const getPresenceUserId = (presence: nkruntime.Presence): string => {
  const p = presence as unknown as { userId?: string; user_id?: string };
  return p.userId || p.user_id || "";
};

const getPresenceUsername = (presence: nkruntime.Presence): string => {
  const p = presence as unknown as { username?: string };
  return p.username || "";
};

const getMessageOpCode = (message: nkruntime.MatchDataMessage): number => {
  const m = message as unknown as { opCode?: number; op_code?: number };
  return typeof m.opCode === "number" ? m.opCode : (m.op_code || 0);
};

const getPositionFromPayload = (message: nkruntime.MatchDataMessage): number | null => {
  const m = message as unknown as { data?: unknown };
  const raw = m.data;

  if (raw === null || raw === undefined) {
    return null;
  }

  let parsed: unknown = raw;

  if (raw instanceof Uint8Array) {
    try {
      parsed = JSON.parse(nkruntime.binaryToString(raw));
    } catch (_e) {
      return null;
    }
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (_e) {
      return null;
    }
  }

  if (typeof parsed === "number" && Number.isInteger(parsed)) {
    return parsed;
  }

  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const value = obj.position ?? obj.index ?? obj.cell ?? obj.pos;

    if (typeof value === "number" && Number.isInteger(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim() !== "") {
      const candidate = Number.parseInt(value, 10);
      return Number.isInteger(candidate) ? candidate : null;
    }
  }

  return null;
};

const getMessagePresence = (message: nkruntime.MatchDataMessage): nkruntime.Presence | null => {
  const m = message as unknown as { sender?: nkruntime.Presence; presence?: nkruntime.Presence };
  return m.sender || m.presence || null;
};

const getMessageSenderUserId = (message: nkruntime.MatchDataMessage): string => {
  const presence = getMessagePresence(message);
  if (!presence) return "";
  return getPresenceUserId(presence);
};

function matchInit(_ctx: nkruntime.Context, _logger: nkruntime.Logger, _nk: nkruntime.Nakama, params: Record<string, unknown>) {
  const state = createInitialState();
  state.roomCode = typeof params.roomCode === "string" ? params.roomCode : "";
  return { state, tickRate: 10, label: makeLabel(state) };
}

function matchJoinAttempt(
  _ctx: nkruntime.Context,
  _logger: nkruntime.Logger,
  _nk: nkruntime.Nakama,
  _dispatcher: nkruntime.MatchDispatcher,
  _tick: number,
  state: MatchState,
  presence: nkruntime.Presence,
  _metadata: Record<string, unknown>,
) {
  const userId = getPresenceUserId(presence);
  if (state.playerOrder.length >= 2 && !state.players[userId]) {
    return { state, accept: false, rejectMessage: "Match is full" };
  }
  return { state, accept: true };
}

function matchJoin(
  _ctx: nkruntime.Context,
  _logger: nkruntime.Logger,
  _nk: nkruntime.Nakama,
  dispatcher: nkruntime.MatchDispatcher,
  _tick: number,
  state: MatchState,
  presences: nkruntime.Presence[],
) {
  for (const presence of presences) {
    const userId = getPresenceUserId(presence);
    const username = getPresenceUsername(presence);

    if (!userId) {
      continue;
    }

    if (!state.players[userId]) {
      const mark: "X" | "O" = state.playerOrder.length === 0 ? "X" : "O";
      state.players[userId] = {
        userId,
        username,
        mark,
      };
      state.playerOrder.push(userId);
    }
  }

  if (state.playerOrder.length === 2) {
    state.started = true;
  }

  dispatcher.matchLabelUpdate(makeLabel(state));
  dispatcher.broadcastMessage(MATCH_OPCODES.STATE, JSON.stringify(buildPublicState(state)));
  return { state };
}

function matchLeave(
  _ctx: nkruntime.Context,
  _logger: nkruntime.Logger,
  _nk: nkruntime.Nakama,
  dispatcher: nkruntime.MatchDispatcher,
  _tick: number,
  state: MatchState,
  presences: nkruntime.Presence[],
) {
  for (const presence of presences) {
    const userId = getPresenceUserId(presence);
    if (state.players[userId]) {
      delete state.players[userId];
      state.playerOrder = state.playerOrder.filter((id) => id !== userId);
    }
  }

  state.started = state.playerOrder.length === 2;
  if (!state.started) {
    state.winner = "";
  }

  dispatcher.matchLabelUpdate(makeLabel(state));
  dispatcher.broadcastMessage(MATCH_OPCODES.STATE, JSON.stringify(buildPublicState(state)));
  return { state };
}

function matchLoop(
  _ctx: nkruntime.Context,
  _logger: nkruntime.Logger,
  _nk: nkruntime.Nakama,
  dispatcher: nkruntime.MatchDispatcher,
  _tick: number,
  state: MatchState,
  messages: nkruntime.MatchDataMessage[],
) {
  for (const message of messages) {
    const opCode = getMessageOpCode(message);
    const hasPayloadMove = opCode === MATCH_OPCODES.MOVE;
    const hasOpcodeMove = opCode >= MATCH_OPCODES.MOVE_BASE && opCode <= MATCH_OPCODES.MOVE_BASE + 8;

    if (!hasPayloadMove && !hasOpcodeMove) {
      continue;
    }

    const senderPresence = getMessagePresence(message);
    const senderUserId = getMessageSenderUserId(message);

    if (!state.started || state.winner !== "") {
      if (senderPresence) {
        dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Match not active" }), [senderPresence]);
      }
      continue;
    }

    const player = state.players[senderUserId];
    if (!player) {
      if (senderPresence) {
        dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Player not in match" }), [senderPresence]);
      }
      continue;
    }

    if (player.mark !== state.currentTurn) {
      if (senderPresence) {
        dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Not your turn" }), [senderPresence]);
      }
      continue;
    }

    const position = hasOpcodeMove ? opCode - MATCH_OPCODES.MOVE_BASE : getPositionFromPayload(message);
    if (position === null || position < 0 || position > 8) {
      if (senderPresence) {
        dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Move out of bounds" }), [senderPresence]);
      }
      continue;
    }

    if (state.board[position] !== "") {
      if (senderPresence) {
        dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Cell already taken" }), [senderPresence]);
      }
      continue;
    }

    state.board[position] = player.mark;
    state.moveCount += 1;

    const winner = getWinner(state.board);
    if (winner !== "") {
      state.winner = winner;
    } else if (state.moveCount >= 9) {
      state.winner = "DRAW";
    } else {
      state.currentTurn = state.currentTurn === "X" ? "O" : "X";
    }

    dispatcher.broadcastMessage(MATCH_OPCODES.STATE, JSON.stringify(buildPublicState(state)));
  }

  return { state };
}

function matchTerminate(
  _ctx: nkruntime.Context,
  _logger: nkruntime.Logger,
  _nk: nkruntime.Nakama,
  _dispatcher: nkruntime.MatchDispatcher,
  _tick: number,
  state: MatchState,
  _graceSeconds: number,
) {
  return { state };
}

function matchSignal(
  _ctx: nkruntime.Context,
  _logger: nkruntime.Logger,
  _nk: nkruntime.Nakama,
  _dispatcher: nkruntime.MatchDispatcher,
  _tick: number,
  state: MatchState,
  data: string,
) {
  return { state, data };
}

function createMatchRpc(ctx: nkruntime.Context, _logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
  const parsed = payload ? JSON.parse(payload) : {};
  const roomCode = typeof parsed.roomCode === "string" && parsed.roomCode.trim() !== ""
    ? parsed.roomCode.trim()
    : `ROOM-${ctx.userId.slice(0, 6).toUpperCase()}`;
  const matchId = nk.matchCreate(MATCH_NAME, { roomCode, creator: ctx.userId });
  return JSON.stringify({ matchId });
}

function listMatchesRpc(_ctx: nkruntime.Context, _logger: nkruntime.Logger, nk: nkruntime.Nakama, _payload: string): string {
  const matches = nk.matchList(20, true, "", 0, 1, "+label.status:waiting");
  const rooms = matches.map((m) => {
    let roomCode = "";
    try {
      const parsed = JSON.parse(m.label);
      roomCode = typeof parsed.roomCode === "string" ? parsed.roomCode : "";
    } catch (_e) {
      roomCode = "";
    }

    return {
      matchId: m.matchId,
      size: m.size,
      roomCode,
    };
  });

  return JSON.stringify({ rooms });
}

function quickMatchRpc(ctx: nkruntime.Context, _logger: nkruntime.Logger, nk: nkruntime.Nakama, _payload: string): string {
  const waiting = nk.matchList(20, true, "", 0, 1, "+label.status:waiting");
  if (waiting.length > 0) {
    return JSON.stringify({
      matchId: waiting[0].matchId,
      opCode: RPC_OPCODES.QUICK_MATCH,
    });
  }

  const roomCode = `QM-${ctx.userId.slice(0, 6).toUpperCase()}`;
  const matchId = nk.matchCreate(MATCH_NAME, { roomCode, creator: ctx.userId });
  return JSON.stringify({
    matchId,
    roomCode,
    opCode: RPC_OPCODES.CREATE_MATCH,
  });
}

function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer): void {
  void ctx;
  void nk;

  initializer.registerMatch(MATCH_NAME, {
    matchInit,
    matchJoinAttempt,
    matchJoin,
    matchLeave,
    matchLoop,
    matchTerminate,
    matchSignal,
  });

  initializer.registerRpc("create_match", createMatchRpc);
  initializer.registerRpc("list_matches", listMatchesRpc);
  initializer.registerRpc("quick_match", quickMatchRpc);

  logger.info("Registered match handlers: %s", MATCH_NAME);
}
