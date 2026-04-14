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
    username: p.username,
    mark: p.mark,
  })),
});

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
  if (state.playerOrder.length >= 2 && !state.players[presence.userId]) {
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
    if (!state.players[presence.userId]) {
      const mark: "X" | "O" = state.playerOrder.length === 0 ? "X" : "O";
      state.players[presence.userId] = {
        userId: presence.userId,
        username: presence.username,
        mark,
      };
      state.playerOrder.push(presence.userId);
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
    if (state.players[presence.userId]) {
      delete state.players[presence.userId];
      state.playerOrder = state.playerOrder.filter((id) => id !== presence.userId);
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
    if (message.opCode !== MATCH_OPCODES.MOVE) {
      continue;
    }

    if (!state.started || state.winner !== "") {
      dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Match not active" }), [message.sender]);
      continue;
    }

    const player = state.players[message.sender.userId];
    if (!player) {
      dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Player not in match" }), [message.sender]);
      continue;
    }

    if (player.mark !== state.currentTurn) {
      dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Not your turn" }), [message.sender]);
      continue;
    }

    let payload: { position: number };
    try {
      payload = JSON.parse(nkruntime.binaryToString(message.data));
    } catch (_e) {
      dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Invalid move payload" }), [message.sender]);
      continue;
    }

    const position = payload.position;
    if (!Number.isInteger(position) || position < 0 || position > 8) {
      dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Move out of bounds" }), [message.sender]);
      continue;
    }

    if (state.board[position] !== "") {
      dispatcher.broadcastMessage(MATCH_OPCODES.ERROR, JSON.stringify({ message: "Cell already taken" }), [message.sender]);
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
