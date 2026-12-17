import {
  generateRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  sanitizePlayerName
} from "./security.js";
import {
  initRealtimeDb,
  createRoomInDb,
  joinRoomInDb,
  setRoomGame,
  updateGameState,
  subscribeRoom
} from "./rtdb.js";
import { createInitialMineState, renderMineGame } from "./game-mine.js";
import { createInitialFifteenState, renderFifteenGame } from "./game-fifteen.js";
import { createInitialWordState, renderWordGame } from "./game-word.js";

let firebaseConfig = null;
let dbReady = false;
try {
  const mod = await import("./config.local.js");
  firebaseConfig = mod.FIREBASE_CONFIG;
  initRealtimeDb(firebaseConfig);
  dbReady = true;
} catch (err) {
  console.warn("config.local.js 読み込み失敗:", err);
}

const appState = {
  roomCode: null,
  role: null,
  playerName: "ゲスト",
  unsubscribe: null,
  roomData: {
    game: "none",
    players: {},
    state: null
  }
};

const els = {
  btnBackLobby: document.getElementById("btn-back-lobby"),
  roomBadge: document.getElementById("room-badge"),
  turnIndicator: document.getElementById("turn-indicator"),
  playerBadge: document.getElementById("player-badge"),
  lobbyView: document.getElementById("lobby-view"),
  gameView: document.getElementById("game-view"),
  gameMount: document.getElementById("game-mount"),
  playerNameInput: document.getElementById("player-name-input"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  roomCodeInput: document.getElementById("room-code-input"),
  btnJoinRoom: document.getElementById("btn-join-room"),
  roomDashboard: document.getElementById("room-dashboard"),
  activeRoomCode: document.getElementById("active-room-code"),
  btnCopyCode: document.getElementById("btn-copy-code"),
  p1NameDisplay: document.getElementById("p1-name-display"),
  p2NameDisplay: document.getElementById("p2-name-display"),
  statusMessage: document.getElementById("status-message")
};

function setStatus(msg) {
  els.statusMessage.textContent = msg;
}

function getInitialStateForGame(gameKey) {
  if (gameKey === "mine") return createInitialMineState();
  if (gameKey === "fifteen") return createInitialFifteenState();
  if (gameKey === "word") return createInitialWordState();
  return null;
}

function renderTurnPill() {
  const game = appState.roomData?.game;
  const st = appState.roomData?.state;

  if (!appState.roomCode) {
    els.turnIndicator.textContent = "待機中";
    els.turnIndicator.classList.remove("is-my-turn");
    return;
  }
  if (!game || game === "none") {
    els.turnIndicator.textContent = "ゲーム選択中";
    els.turnIndicator.classList.remove("is-my-turn");
    return;
  }

  if (game === "mine" || game === "word") {
    const isMyTurn = st?.turn === appState.role && !st?.winner && !st?.loser;
    els.turnIndicator.textContent = isMyTurn ? "あなたの番" : "相手の番";
    els.turnIndicator.classList.toggle("is-my-turn", Boolean(isMyTurn));
  } else if (game === "fifteen") {
    const alreadyPicked = st?.picks?.[appState.role] !== null && st?.picks?.[appState.role] !== undefined;
    const isMyAction = !alreadyPicked && !st?.winner;
    els.turnIndicator.textContent = isMyAction ? "カード選択中" : "待機中";
    els.turnIndicator.classList.toggle("is-my-turn", Boolean(isMyAction));
  }
}

function renderAll() {
  const inRoom = Boolean(appState.roomCode);
  const game = appState.roomData?.game || "none";

  els.btnBackLobby.hidden = !inRoom || game === "none";
  els.roomBadge.hidden = !inRoom;
  els.roomBadge.textContent = inRoom ? `ROOM: ${appState.roomCode}` : "";
  els.playerBadge.textContent = appState.role
    ? `${appState.role.toUpperCase()}・${appState.playerName}`
    : "未入室";

  renderTurnPill();

  if (!inRoom || game === "none") {
    els.lobbyView.hidden = false;
    els.gameView.hidden = true;
    els.roomDashboard.hidden = !inRoom;
    els.activeRoomCode.textContent = appState.roomCode || "------";
    els.p1NameDisplay.textContent = appState.roomData?.players?.p1?.name || "未参加";
    els.p2NameDisplay.textContent = appState.roomData?.players?.p2?.name || "待機中...";
    return;
  }

  els.lobbyView.hidden = true;
  els.gameView.hidden = false;

  const ctx = {
    state: appState.roomData.state,
    myRole: appState.role,
    players: appState.roomData.players || {},
    onCommit: async (nextState) => {
      appState.roomData.state = nextState;
      renderAll();
      if (dbReady && appState.roomCode) {
        await updateGameState(appState.roomCode, nextState);
      }
    }
  };

  if (!ctx.state) {
    ctx.state = getInitialStateForGame(game);
  }

  if (game === "mine") {
    renderMineGame(els.gameMount, ctx);
  } else if (game === "fifteen") {
    renderFifteenGame(els.gameMount, ctx);
  } else if (game === "word") {
    renderWordGame(els.gameMount, ctx);
  }
}

function attachRoomListener(code) {
  if (appState.unsubscribe) {
    appState.unsubscribe();
    appState.unsubscribe = null;
  }
  if (!dbReady) return;

  appState.unsubscribe = subscribeRoom(code, (data) => {
    if (!data) return;
    appState.roomData = {
      game: data.game || "none",
      players: data.players || {},
      state: data.state || null
    };
    renderAll();
  });
}

els.btnCreateRoom.addEventListener("click", async () => {
  if (!dbReady) {
    setStatus("config.local.js が読み込めないためFirebaseに接続できません。");
    return;
  }
  const name = sanitizePlayerName(els.playerNameInput.value);
  const code = generateRoomCode(6);
  try {
    await createRoomInDb(code, name);
    appState.roomCode = code;
    appState.role = "p1";
    appState.playerName = name;
    appState.roomData = { game: "none", players: { p1: { name } }, state: null };
    attachRoomListener(code);
    renderAll();
    setStatus(`ルーム ${code} を作成しました。相手にコードを伝えてください。`);
  } catch (err) {
    setStatus(`部屋作成エラー: ${err.message}`);
  }
});

els.btnJoinRoom.addEventListener("click", async () => {
  if (!dbReady) {
    setStatus("config.local.js が読み込めないためFirebaseに接続できません。");
    return;
  }
  const code = normalizeRoomCode(els.roomCodeInput.value);
  els.roomCodeInput.value = code;
  if (!isValidRoomCode(code)) {
    setStatus("6桁の英数字ルームコードを入力してください。");
    return;
  }
  const name = sanitizePlayerName(els.playerNameInput.value);
  try {
    const res = await joinRoomInDb(code, name);
    if (!res.ok) {
      setStatus(res.reason);
      return;
    }
    appState.roomCode = code;
    appState.role = "p2";
    appState.playerName = name;
    attachRoomListener(code);
    renderAll();
    setStatus(`ルーム ${code} に入室しました。`);
  } catch (err) {
    setStatus(`入室エラー: ${err.message}`);
  }
});

els.btnCopyCode.addEventListener("click", async () => {
  if (!appState.roomCode) return;
  try {
    await navigator.clipboard.writeText(appState.roomCode);
    setStatus("ルームコードをコピーしました。");
  } catch {
    setStatus(`コード: ${appState.roomCode}`);
  }
});

document.querySelectorAll(".game-card").forEach((btn) => {
  btn.addEventListener("click", async () => {
    if (!appState.roomCode) {
      setStatus("先に部屋を作成または入室してください。");
      return;
    }
    const gameKey = btn.dataset.game;
    const initState = getInitialStateForGame(gameKey);
    appState.roomData.game = gameKey;
    appState.roomData.state = initState;
    renderAll();
    if (dbReady) {
      await setRoomGame(appState.roomCode, gameKey, initState);
    }
  });
});

els.btnBackLobby.addEventListener("click", async () => {
  appState.roomData.game = "none";
  appState.roomData.state = null;
  renderAll();
  if (dbReady && appState.roomCode) {
    await setRoomGame(appState.roomCode, "none", null);
  }
});

renderAll();