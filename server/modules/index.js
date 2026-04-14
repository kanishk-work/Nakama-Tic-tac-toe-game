"use strict";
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
const createInitialState = () => ({
    board: ["", "", "", "", "", "", "", "", ""],
    players: {},
    playerOrder: [],
    roomCode: "",
    currentTurn: "X",
    started: false,
    winner: "",
    moveCount: 0,
});
const makeLabel = (state) => JSON.stringify({
    roomCode: state.roomCode,
    status: state.playerOrder.length < 2 ? "waiting" : "playing",
    players: state.playerOrder.length,
});
const getWinner = (board) => {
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
const buildPublicState = (state) => ({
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
const getPresenceUserId = (presence) => {
    const p = presence;
    return p.userId || p.user_id || "";
};
const getPresenceUsername = (presence) => {
    const p = presence;
    return p.username || "";
};
const getMessageOpCode = (message) => {
    const m = message;
    return typeof m.opCode === "number" ? m.opCode : (m.op_code || 0);
};
const getPositionFromPayload = (message) => {
    var _a, _b, _c;
    const m = message;
    const raw = m.data;
    if (raw === null || raw === undefined) {
        return null;
    }
    let parsed = raw;
    if (raw instanceof Uint8Array) {
        try {
            parsed = JSON.parse(nkruntime.binaryToString(raw));
        }
        catch (_e) {
            return null;
        }
    }
    else if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!trimmed) {
            return null;
        }
        try {
            parsed = JSON.parse(trimmed);
        }
        catch (_e) {
            return null;
        }
    }
    if (typeof parsed === "number" && Number.isInteger(parsed)) {
        return parsed;
    }
    if (parsed && typeof parsed === "object") {
        const obj = parsed;
        const value = (_c = (_b = (_a = obj.position) !== null && _a !== void 0 ? _a : obj.index) !== null && _b !== void 0 ? _b : obj.cell) !== null && _c !== void 0 ? _c : obj.pos;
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
const getMessagePresence = (message) => {
    const m = message;
    return m.sender || m.presence || null;
};
const getMessageSenderUserId = (message) => {
    const presence = getMessagePresence(message);
    if (!presence)
        return "";
    return getPresenceUserId(presence);
};
function matchInit(_ctx, _logger, _nk, params) {
    const state = createInitialState();
    state.roomCode = typeof params.roomCode === "string" ? params.roomCode : "";
    return { state, tickRate: 10, label: makeLabel(state) };
}
function matchJoinAttempt(_ctx, _logger, _nk, _dispatcher, _tick, state, presence, _metadata) {
    const userId = getPresenceUserId(presence);
    if (state.playerOrder.length >= 2 && !state.players[userId]) {
        return { state, accept: false, rejectMessage: "Match is full" };
    }
    return { state, accept: true };
}
function matchJoin(_ctx, _logger, _nk, dispatcher, _tick, state, presences) {
    for (const presence of presences) {
        const userId = getPresenceUserId(presence);
        const username = getPresenceUsername(presence);
        if (!userId) {
            continue;
        }
        if (!state.players[userId]) {
            const mark = state.playerOrder.length === 0 ? "X" : "O";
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
function matchLeave(_ctx, _logger, _nk, dispatcher, _tick, state, presences) {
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
function matchLoop(_ctx, _logger, _nk, dispatcher, _tick, state, messages) {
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
        }
        else if (state.moveCount >= 9) {
            state.winner = "DRAW";
        }
        else {
            state.currentTurn = state.currentTurn === "X" ? "O" : "X";
        }
        dispatcher.broadcastMessage(MATCH_OPCODES.STATE, JSON.stringify(buildPublicState(state)));
    }
    return { state };
}
function matchTerminate(_ctx, _logger, _nk, _dispatcher, _tick, state, _graceSeconds) {
    return { state };
}
function matchSignal(_ctx, _logger, _nk, _dispatcher, _tick, state, data) {
    return { state, data };
}
function createMatchRpc(ctx, _logger, nk, payload) {
    const parsed = payload ? JSON.parse(payload) : {};
    const roomCode = typeof parsed.roomCode === "string" && parsed.roomCode.trim() !== ""
        ? parsed.roomCode.trim()
        : `ROOM-${ctx.userId.slice(0, 6).toUpperCase()}`;
    const matchId = nk.matchCreate(MATCH_NAME, { roomCode, creator: ctx.userId });
    return JSON.stringify({ matchId });
}
function listMatchesRpc(_ctx, _logger, nk, _payload) {
    const matches = nk.matchList(20, true, "", 0, 1, "+label.status:waiting");
    const rooms = matches.map((m) => {
        let roomCode = "";
        try {
            const parsed = JSON.parse(m.label);
            roomCode = typeof parsed.roomCode === "string" ? parsed.roomCode : "";
        }
        catch (_e) {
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
function quickMatchRpc(ctx, _logger, nk, _payload) {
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
function InitModule(ctx, logger, nk, initializer) {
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
