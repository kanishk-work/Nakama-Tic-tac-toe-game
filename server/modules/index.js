"use strict";
const RPC_OPCODES = {
    QUICK_MATCH: 1,
    CREATE_MATCH: 2,
};
const MATCH_OPCODES = {
    STATE: 1,
    MOVE: 2,
    ERROR: 3,
};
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
        username: p.username,
        mark: p.mark,
    })),
});
const registerMatchHandlers = (initializer, logger) => {
    const matchName = "tic_tac_toe_authoritative";
    initializer.registerMatch(matchName, {
        matchInit: (ctx, _logger, _nk, params) => {
            const state = createInitialState();
            state.roomCode = typeof params.roomCode === "string" ? params.roomCode : "";
            const tickRate = 10;
            const label = makeLabel(state);
            return { state, tickRate, label };
        },
        matchJoinAttempt: (_ctx, _logger, _nk, _dispatcher, _tick, state, presence, _metadata) => {
            if (state.playerOrder.length >= 2 && !state.players[presence.userId]) {
                return { state, accept: false, rejectMessage: "Match is full" };
            }
            return { state, accept: true };
        },
        matchJoin: (_ctx, _logger, _nk, dispatcher, _tick, state, presences) => {
            for (const presence of presences) {
                if (!state.players[presence.userId]) {
                    const mark = state.playerOrder.length === 0 ? "X" : "O";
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
        },
        matchLeave: (_ctx, _logger, _nk, dispatcher, _tick, state, presences) => {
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
        },
        matchLoop: (_ctx, _logger, _nk, dispatcher, _tick, state, messages) => {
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
                let payload;
                try {
                    payload = JSON.parse(nkruntime.binaryToString(message.data));
                }
                catch (_e) {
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
        },
        matchTerminate: (_ctx, _logger, _nk, _dispatcher, _tick, state, _graceSeconds) => {
            return { state };
        },
        matchSignal: (_ctx, _logger, _nk, _dispatcher, _tick, state, data) => {
            return { state, data };
        },
    });
    initializer.registerRpc("create_match", (ctx, _logger, nk, payload) => {
        const parsed = payload ? JSON.parse(payload) : {};
        const roomCode = typeof parsed.roomCode === "string" && parsed.roomCode.trim() !== ""
            ? parsed.roomCode.trim()
            : `ROOM-${ctx.userId.slice(0, 6).toUpperCase()}`;
        const matchId = nk.matchCreate(matchName, { roomCode, creator: ctx.userId });
        return JSON.stringify({ matchId });
    });
    initializer.registerRpc("list_matches", (_ctx, _logger, nk, _payload) => {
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
    });
    initializer.registerRpc("quick_match", (ctx, _logger, nk, _payload) => {
        const waiting = nk.matchList(20, true, "", 0, 1, "+label.status:waiting");
        if (waiting.length > 0) {
            return JSON.stringify({
                matchId: waiting[0].matchId,
                opCode: RPC_OPCODES.QUICK_MATCH,
            });
        }
        const roomCode = `QM-${ctx.userId.slice(0, 6).toUpperCase()}`;
        const matchId = nk.matchCreate(matchName, { roomCode, creator: ctx.userId });
        return JSON.stringify({
            matchId,
            roomCode,
            opCode: RPC_OPCODES.CREATE_MATCH,
        });
    });
    logger.info("Registered match handlers: %s", matchName);
};
const InitModule = (ctx, logger, nk, initializer) => {
    void ctx;
    void nk;
    registerMatchHandlers(initializer, logger);
};
globalThis.InitModule = InitModule;
