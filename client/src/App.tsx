import { useEffect, useMemo, useState } from "react";
import { Client, Session, Socket } from "@heroiclabs/nakama-js";

type Cell = "" | "X" | "O";

type Player = {
  username: string;
  mark: "X" | "O";
};

type GameState = {
  board: Cell[];
  currentTurn: "X" | "O";
  started: boolean;
  winner: "" | "X" | "O" | "DRAW";
  moveCount: number;
  players: Player[];
};

type Room = {
  matchId: string;
  roomCode: string;
  size: number;
};

const MATCH_OPCODES = {
  STATE: 1,
  MOVE: 2,
  ERROR: 3,
};

const getEnv = (name: string, fallback: string): string => {
  const value = import.meta.env[name] as string | undefined;
  return value && value.length > 0 ? value : fallback;
};

const host = getEnv("VITE_NAKAMA_HOST", "127.0.0.1");
const httpPort = getEnv("VITE_NAKAMA_HTTP_PORT", "7350");
const serverKey = getEnv("VITE_NAKAMA_SERVER_KEY", "defaultkey");
const useSSL = getEnv("VITE_NAKAMA_USE_SSL", "false") === "true";

const client = new Client(serverKey, host, httpPort, useSSL);

const emptyState: GameState = {
  board: ["", "", "", "", "", "", "", "", ""],
  currentTurn: "X",
  started: false,
  winner: "",
  moveCount: 0,
  players: [],
};

const createDeviceId = (): string => {
  const key = "nakama-ttt-device-id";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const generated = `web-${crypto.randomUUID()}`;
  localStorage.setItem(key, generated);
  return generated;
};

export default function App() {
  const [username, setUsername] = useState<string>(() => localStorage.getItem("nakama-ttt-username") || "");
  const [session, setSession] = useState<Session | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [matchId, setMatchId] = useState<string>("");
  const [gameState, setGameState] = useState<GameState>(emptyState);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomCode, setRoomCode] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const me = useMemo(() => gameState.players.find((p) => p.username === username) || null, [gameState.players, username]);

  useEffect(() => {
    if (!socket) return;

    socket.onmatchdata = (message) => {
      const decoded = new TextDecoder().decode(message.data);

      if (message.op_code === MATCH_OPCODES.ERROR) {
        try {
          const parsed = JSON.parse(decoded) as { message?: string };
          setError(parsed.message || "Server rejected request");
        } catch {
          setError("Server rejected request");
        }
        return;
      }

      if (message.op_code === MATCH_OPCODES.STATE) {
        try {
          const parsed = JSON.parse(decoded) as GameState;
          setGameState(parsed);
          setError("");
        } catch {
          setError("Invalid state update from server");
        }
      }
    };

    socket.onchannelmessage = () => {
      // Intentionally unused for this match-based game flow.
    };

    socket.ondisconnect = () => {
      setError("Disconnected from server");
    };
  }, [socket]);

  const authenticate = async () => {
    if (!username.trim()) {
      setError("Please enter a username");
      return;
    }

    setLoading(true);
    setError("");

    try {
      localStorage.setItem("nakama-ttt-username", username.trim());
      const authSession = await client.authenticateDevice(createDeviceId(), true, username.trim());
      const realtime = client.createSocket(useSSL, false);
      await realtime.connect(authSession, true);
      setSession(authSession);
      setSocket(realtime);
    } catch {
      setError("Failed to authenticate with Nakama");
    } finally {
      setLoading(false);
    }
  };

  const fetchRooms = async () => {
    if (!session) return;
    setLoading(true);
    setError("");

    try {
      const res = await client.rpc(session, "list_matches", {});
      const parsed = (res.payload || {}) as { rooms?: Room[] };
      setRooms(parsed.rooms || []);
    } catch {
      setError("Failed to fetch rooms");
    } finally {
      setLoading(false);
    }
  };

  const createRoom = async () => {
    if (!session || !socket) return;
    setLoading(true);
    setError("");

    try {
      const res = await client.rpc(session, "create_match", { roomCode: roomCode.trim() });
      const parsed = (res.payload || {}) as { matchId: string };
      const joined = await socket.joinMatch(parsed.matchId);
      setMatchId(joined.match_id);
      setGameState(emptyState);
    } catch {
      setError("Failed to create room");
    } finally {
      setLoading(false);
    }
  };

  const quickMatch = async () => {
    if (!session || !socket) return;
    setLoading(true);
    setError("");

    try {
      const res = await client.rpc(session, "quick_match", {});
      const parsed = (res.payload || {}) as { matchId: string };
      const joined = await socket.joinMatch(parsed.matchId);
      setMatchId(joined.match_id);
      setGameState(emptyState);
    } catch {
      setError("Failed to join quick match");
    } finally {
      setLoading(false);
    }
  };

  const joinRoom = async (id: string) => {
    if (!socket) return;
    setLoading(true);
    setError("");

    try {
      const joined = await socket.joinMatch(id);
      setMatchId(joined.match_id);
      setGameState(emptyState);
    } catch {
      setError("Failed to join room");
    } finally {
      setLoading(false);
    }
  };

  const playMove = async (position: number) => {
    if (!socket || !matchId || !me || gameState.winner) return;
    if (!gameState.started || gameState.currentTurn !== me.mark || gameState.board[position] !== "") return;

    setError("");
    try {
      await socket.sendMatchState(matchId, MATCH_OPCODES.MOVE, JSON.stringify({ position }));
    } catch {
      setError("Failed to send move");
    }
  };

  const statusText = useMemo(() => {
    if (!matchId) return "Not in a match";
    if (!gameState.started) return "Waiting for second player...";
    if (gameState.winner === "DRAW") return "Draw";
    if (gameState.winner === "X" || gameState.winner === "O") return `${gameState.winner} wins`;
    return `Turn: ${gameState.currentTurn}`;
  }, [gameState, matchId]);

  return (
    <div className="page">
      <header className="hero">
        <h1>Nakama Tic-Tac-Toe</h1>
        <p>Server-authoritative multiplayer with React + Nakama</p>
      </header>

      {!session ? (
        <section className="card auth-card">
          <h2>Login</h2>
          <input
            className="input"
            placeholder="Your username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <button className="btn" onClick={authenticate} disabled={loading}>
            {loading ? "Connecting..." : "Connect"}
          </button>
        </section>
      ) : (
        <main className="layout">
          <section className="card controls">
            <h2>Matchmaking</h2>
            <div className="row">
              <input
                className="input"
                placeholder="Optional room code"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value)}
              />
              <button className="btn" onClick={createRoom} disabled={loading}>
                Create Room
              </button>
            </div>
            <div className="row">
              <button className="btn alt" onClick={quickMatch} disabled={loading}>
                Quick Match
              </button>
              <button className="btn alt" onClick={fetchRooms} disabled={loading}>
                Refresh Rooms
              </button>
            </div>
            <div className="room-list">
              {rooms.length === 0 ? <p>No waiting rooms</p> : null}
              {rooms.map((room) => (
                <button key={room.matchId} className="room" onClick={() => joinRoom(room.matchId)}>
                  <span>{room.roomCode || "Room"}</span>
                  <span>{room.size}/2</span>
                </button>
              ))}
            </div>
          </section>

          <section className="card game">
            <div className="meta">
              <p><strong>Player:</strong> {username}</p>
              <p><strong>Match:</strong> {matchId || "-"}</p>
              <p><strong>Status:</strong> {statusText}</p>
            </div>

            <div className="players">
              {gameState.players.map((p) => (
                <div key={p.username + p.mark} className={`pill ${gameState.currentTurn === p.mark ? "active" : ""}`}>
                  {p.username} ({p.mark})
                </div>
              ))}
            </div>

            <div className="board" role="grid" aria-label="tic tac toe board">
              {gameState.board.map((cell, index) => (
                <button
                  key={index}
                  className="cell"
                  onClick={() => playMove(index)}
                  disabled={!gameState.started || !!gameState.winner || cell !== ""}
                >
                  {cell}
                </button>
              ))}
            </div>
          </section>
        </main>
      )}

      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}
