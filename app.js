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
  fetchRoomOnce,
  setRoomGame,
  updateGameState,
  updateGameSubState,
  subscribeRoom,
  subscribeConnection,
  forceReconnect
} from "./rtdb.js";
import { createInitialMineState, renderMineGame } from "./game-mine.js";
import { createInitialFifteenState, renderFifteenGame } from "./game-fifteen.js";
import { createInitialWordState, renderWordGame } from "./game-word.js";
import { createInitialPuyotetState, mountPuyotetGame } from "./game-puyotet.js";

const SESSION_KEY = "arcade_hub_session_v1";
const SOUND_KEY = "arcade_hub_sound_v1";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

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

/* ===== 軽量Web Audio効果音エンジン ===== */
let audioCtx = null;
let soundEnabled = true;
try {
  const savedSound = localStorage.getItem(SOUND_KEY);
  if (savedSound === "off") soundEnabled = false;
} catch {
  // ignore
}

function getAudioContext() {
  if (!soundEnabled) return null;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtor();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = "triangle", gainPeak = 0.08, delay = 0) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // ignore
  }
}

const CHAIN_SCALE = [523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5];

const sfx = {
  tap() {
    playTone(520, 0.05, "triangle", 0.05);
  },
  confirm() {
    playTone(523.25, 0.07, "square", 0.045, 0);
    playTone(783.99, 0.11, "square", 0.045, 0.05);
  },
  chain(level = 1) {
    const idx = Math.max(0, Math.min(CHAIN_SCALE.length - 1, level - 1));
    const freq = CHAIN_SCALE[idx];
    playTone(freq, 0.11, "triangle", 0.08, 0);
    playTone(freq * 1.25, 0.12, "sine", 0.06, 0.06);
  },
  myTurn() {
    playTone(659.25, 0.08, "triangle", 0.06, 0);
    playTone(880, 0.12, "triangle", 0.06, 0.07);
    if (navigator.vibrate) navigator.vibrate(25);
  },
  win() {
    playTone(523.25, 0.09, "square", 0.05, 0);
    playTone(659.25, 0.09, "square", 0.05, 0.08);
    playTone(783.99, 0.11, "square", 0.05, 0.16);
    playTone(1046.5, 0.24, "square", 0.06, 0.25);
    if (navigator.vibrate) navigator.vibrate([30, 40, 60]);
  },
  lose() {
    playTone(220, 0.14, "sawtooth", 0.06, 0);
    playTone(146.83, 0.28, "sawtooth", 0.065, 0.12);
    if (navigator.vibrate) navigator.vibrate([80, 40, 80]);
  }
};

/* ===== セッション保存ヘルパー ===== */
function saveSession(roomCode, role, playerName) {
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ roomCode, role, playerName, savedAt: Date.now() })
    );
  } catch {
    // ignore
  }
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomCode);
    window.history.replaceState({}, "", url.toString());
  } catch {
    // ignore
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.roomCode || !parsed?.role) return null;
    if (Date.now() - Number(parsed.savedAt || 0) > SESSION_TTL_MS) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", url.toString());
  } catch {
    // ignore
  }
}

/* ===== アプリ状態 ===== */
const appState = {
  roomCode: null,
  role: null,
  playerName: "ゲスト",
  unsubscribe: null,
  isConnected: false,
  wasMyTurn: false,
  prevFinishedKey: null,
  activeRealtime: null, // { key, instance }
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
  connBadge: document.getElementById("conn-badge"),
  connText: document.getElementById("conn-text"),
  btnSoundToggle: document.getElementById("btn-sound-toggle"),
  playerBadge: document.getElementById("player-badge"),
  reconnectBanner: document.getElementById("reconnect-banner"),
  lobbyView: document.getElementById("lobby-view"),
  entryControls: document.getElementById("entry-controls"),
  gameView: document.getElementById("game-view"),
  gameMount: document.getElementById("game-mount"),
  playerNameInput: document.getElementById("player-name-input"),
  btnCreateRoom: document.getElementById("btn-create-room"),
  roomCodeInput: document.getElementById("room-code-input"),
  btnJoinRoom: document.getElementById("btn-join-room"),
  roomDashboard: document.getElementById("room-dashboard"),
  activeRoomCode: document.getElementById("active-room-code"),
  btnCopyCode: document.getElementById("btn-copy-code"),
  btnCopyLink: document.getElementById("btn-copy-link"),
  btnLeaveRoom: document.getElementById("btn-leave-room"),
  p1NameDisplay: document.getElementById("p1-name-display"),
  p2NameDisplay: document.getElementById("p2-name-display"),
  statusMessage: document.getElementById("status-message")
};

function setStatus(msg, isError = false) {
  els.statusMessage.textContent = msg;
  els.statusMessage.classList.toggle("is-error", Boolean(isError));
}

function updateSoundButton() {
  els.btnSoundToggle.textContent = soundEnabled ? "🔊" : "🔇";
  els.btnSoundToggle.classList.toggle("is-muted", !soundEnabled);
}

function updateConnectionUI(connected) {
  appState.isConnected = connected;
  els.connBadge.classList.remove("is-connecting", "is-online", "is-offline");
  if (!dbReady) {
    els.connBadge.classList.add("is-offline");
    els.connText.textContent = "未設定";
    els.reconnectBanner.hidden = true;
    return;
  }
  if (connected) {
    els.connBadge.classList.add("is-online");
    els.connText.textContent = "ONLINE";
    els.reconnectBanner.hidden = true;
  } else {
    els.connBadge.classList.add("is-offline");
    els.connText.textContent = "再接続中";
    els.reconnectBanner.hidden = !appState.roomCode;
  }
}

function destroyActiveRealtime() {
  if (appState.activeRealtime) {
    try {
      appState.activeRealtime.instance.destroy();
    } catch {
      // ignore
    }
    appState.activeRealtime = null;
  }
}

function getInitialStateForGame(gameKey) {
  if (gameKey === "mine") return createInitialMineState();
  if (gameKey === "fifteen") return createInitialFifteenState();
  if (gameKey === "word") return createInitialWordState();
  if (gameKey === "puyotet") return createInitialPuyotetState();
  return null;
}

function checkGameSoundTriggers() {
  const game = appState.roomData?.game;
  const st = appState.roomData?.state;
  if (!game || game === "none" || !st) {
    appState.wasMyTurn = false;
    appState.prevFinishedKey = null;
    return;
  }

  let winnerRole = null;
  if (game === "mine" || game === "fifteen" || game === "puyotet") {
    winnerRole = st.winner || null;
  } else if (game === "word" && st.loser) {
    winnerRole = st.loser === "p1" ? "p2" : "p1";
  }

  const finishedKey = winnerRole
    ? `${game}:${winnerRole}:${st.matchId ?? ""}:${st.round ?? ""}:${st.reason ?? ""}:${st.loseReason ?? ""}`
    : null;
  if (finishedKey && finishedKey !== appState.prevFinishedKey) {
    appState.prevFinishedKey = finishedKey;
    if (winnerRole === appState.role) {
      sfx.win();
    } else if (winnerRole === "draw") {
      sfx.confirm();
    } else {
      sfx.lose();
    }
    return;
  }
  if (!finishedKey) {
    appState.prevFinishedKey = null;
  }

  if (game === "puyotet") return;

  let isMyTurnNow = false;
  if (game === "mine" || game === "word") {
    isMyTurnNow = st.turn === appState.role && !winnerRole;
  } else if (game === "fifteen") {
    const picked = st.picks?.[appState.role] !== null && st.picks?.[appState.role] !== undefined;
    isMyTurnNow = !picked && !winnerRole;
  }

  if (isMyTurnNow && !appState.wasMyTurn) {
    sfx.myTurn();
  }
  appState.wasMyTurn = isMyTurnNow;
}

function renderTurnPill() {
  const game = appState.roomData?.game;
  const st = appState.roomData?.state;

  if (!appState.roomCode) {
    els.turnIndicator.textContent = "部屋を作成 または コードで入室";
    els.turnIndicator.classList.remove("is-my-turn", "is-finished");
    return;
  }
  if (!game || game === "none") {
    const p2Joined = Boolean(appState.roomData?.players?.p2?.name);
    els.turnIndicator.textContent = p2Joined
      ? "対戦準備OK！遊ぶゲームを選ぼう"
      : "相手の入室を待っています…";
    els.turnIndicator.classList.toggle("is-my-turn", p2Joined);
    els.turnIndicator.classList.remove("is-finished");
    return;
  }

  const finished = Boolean(st?.winner || st?.loser || st?.phase === "finished");
  els.turnIndicator.classList.toggle("is-finished", finished);

  if (finished) {
    els.turnIndicator.textContent = "GAME SET!";
    els.turnIndicator.classList.remove("is-my-turn");
    return;
  }

  if (game === "puyotet") {
    const playing = st?.phase === "playing";
    els.turnIndicator.textContent = playing ? "⚡ REALTIME BATTLE!" : "🧩 スタイルを選んで準備OK";
    els.turnIndicator.classList.toggle("is-my-turn", playing);
  } else if (game === "mine" || game === "word") {
    const isMyTurn = st?.turn === appState.role;
    els.turnIndicator.textContent = isMyTurn ? "🔥 YOUR TURN（あなたの番）" : "⏳ 相手の操作を待っています";
    els.turnIndicator.classList.toggle("is-my-turn", Boolean(isMyTurn));
  } else if (game === "fifteen") {
    const alreadyPicked = st?.picks?.[appState.role] !== null && st?.picks?.[appState.role] !== undefined;
    const isMyAction = !alreadyPicked;
    els.turnIndicator.textContent = isMyAction ? "🃏 カードを1枚選んでください" : "⏳ 相手の選択を待っています";
    els.turnIndicator.classList.toggle("is-my-turn", Boolean(isMyAction));
  }
}

function renderAll() {
  const inRoom = Boolean(appState.roomCode);
  const game = appState.roomData?.game || "none";

  els.btnBackLobby.hidden = !inRoom || game === "none";
  els.roomBadge.hidden = !inRoom;
  els.roomBadge.textContent = inRoom ? `#${appState.roomCode}` : "";
  els.playerBadge.textContent = appState.role
    ? `${appState.role.toUpperCase()}・${appState.playerName}`
    : "未入室";
  els.playerBadge.classList.toggle("badge-p1", appState.role === "p1");
  els.playerBadge.classList.toggle("badge-p2", appState.role === "p2");

  if (dbReady && !appState.isConnected && inRoom) {
    els.reconnectBanner.hidden = false;
  } else {
    els.reconnectBanner.hidden = true;
  }

  renderTurnPill();
  checkGameSoundTriggers();

  if (!inRoom || game === "none") {
    destroyActiveRealtime();
    els.lobbyView.hidden = false;
    els.gameView.hidden = true;
    els.entryControls.hidden = inRoom;
    els.roomDashboard.hidden = !inRoom;
    els.activeRoomCode.textContent = appState.roomCode || "------";
    els.p1NameDisplay.textContent = appState.roomData?.players?.p1?.name || "未参加";
    els.p2NameDisplay.textContent = appState.roomData?.players?.p2?.name || "待機中...";
    return;
  }

  els.lobbyView.hidden = true;
  els.gameView.hidden = false;

  const ctx = {
    state: appState.roomData.state || getInitialStateForGame(game),
    myRole: appState.role,
    players: appState.roomData.players || {},
    sfx,
    onCommit: async (nextState) => {
      sfx.tap();
      appState.roomData.state = nextState;
      renderAll();
      if (dbReady && appState.roomCode) {
        try {
          await updateGameState(appState.roomCode, nextState);
        } catch (err) {
          console.error("状態同期エラー:", err);
          setStatus("送信に失敗しました。再接続後に自動で同期されます。", true);
        }
      }
    },
    onCommitSub: async (subPath, partialData) => {
      if (dbReady && appState.roomCode) {
        try {
          await updateGameSubState(appState.roomCode, subPath, partialData);
        } catch (err) {
          console.error("部分同期エラー:", err);
        }
      }
    }
  };

  if (game === "puyotet") {
    if (appState.activeRealtime?.key === "puyotet") {
      appState.activeRealtime.instance.update(ctx);
    } else {
      destroyActiveRealtime();
      const instance = mountPuyotetGame(els.gameMount, ctx);
      appState.activeRealtime = { key: "puyotet", instance };
    }
    return;
  }

  destroyActiveRealtime();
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

async function resyncCurrentRoom() {
  if (!dbReady || !appState.roomCode) return;
  forceReconnect();
  try {
    const latest = await fetchRoomOnce(appState.roomCode);
    if (latest) {
      appState.roomData = {
        game: latest.game || "none",
        players: latest.players || {},
        state: latest.state || null
      };
      attachRoomListener(appState.roomCode);
      renderAll();
    }
  } catch (err) {
    console.warn("再同期失敗:", err);
  }
}

async function tryAutoRestore() {
  const urlParams = new URLSearchParams(window.location.search);
  const urlRoom = normalizeRoomCode(urlParams.get("room") || "");
  const saved = loadSession();

  if (saved?.playerName) {
    els.playerNameInput.value = saved.playerName;
  }

  if (isValidRoomCode(urlRoom) && (!saved || saved.roomCode !== urlRoom)) {
    els.roomCodeInput.value = urlRoom;
    setStatus(`招待ルーム ${urlRoom} が入力されています。名前を入れて「入室する」を押してください。`);
    return;
  }

  if (!dbReady || !saved || !isValidRoomCode(saved.roomCode)) return;

  try {
    const existing = await fetchRoomOnce(saved.roomCode);
    if (!existing) {
      clearSession();
      return;
    }
    appState.roomCode = saved.roomCode;
    appState.role = saved.role;
    appState.playerName = saved.playerName;
    appState.roomData = {
      game: existing.game || "none",
      players: existing.players || {},
      state: existing.state || null
    };
    attachRoomListener(saved.roomCode);
    renderAll();
    setStatus(`ルーム ${saved.roomCode} に自動復帰しました。`);
  } catch (err) {
    console.warn("自動復帰エラー:", err);
  }
}

/* ===== イベントハンドラ ===== */
els.btnSoundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  try {
    localStorage.setItem(SOUND_KEY, soundEnabled ? "on" : "off");
  } catch {
    // ignore
  }
  updateSoundButton();
  if (soundEnabled) sfx.tap();
});

els.btnCreateRoom.addEventListener("click", async () => {
  if (!dbReady) {
    setStatus("config.local.js が読み込めないためFirebaseに接続できません。", true);
    return;
  }
  sfx.confirm();
  const name = sanitizePlayerName(els.playerNameInput.value);
  const code = generateRoomCode(6);
  try {
    await createRoomInDb(code, name);
    appState.roomCode = code;
    appState.role = "p1";
    appState.playerName = name;
    appState.roomData = { game: "none", players: { p1: { name } }, state: null };
    saveSession(code, "p1", name);
    attachRoomListener(code);
    renderAll();
    setStatus(`ルーム ${code} を作成しました！「招待URL」かコードを相手に送ってください。`);
  } catch (err) {
    setStatus(`部屋作成エラー: ${err.message}`, true);
  }
});

els.btnJoinRoom.addEventListener("click", async () => {
  if (!dbReady) {
    setStatus("config.local.js が読み込めないためFirebaseに接続できません。", true);
    return;
  }
  const code = normalizeRoomCode(els.roomCodeInput.value);
  els.roomCodeInput.value = code;
  if (!isValidRoomCode(code)) {
    setStatus("6桁の英数字ルームコードを入力してください。", true);
    return;
  }
  sfx.confirm();
  const name = sanitizePlayerName(els.playerNameInput.value);
  try {
    const res = await joinRoomInDb(code, name);
    if (!res.ok) {
      setStatus(res.reason, true);
      return;
    }
    appState.roomCode = code;
    appState.role = "p2";
    appState.playerName = name;
    saveSession(code, "p2", name);
    attachRoomListener(code);
    renderAll();
    setStatus(`ルーム ${code} に入室しました！`);
  } catch (err) {
    setStatus(`入室エラー: ${err.message}`, true);
  }
});

els.btnCopyCode.addEventListener("click", async () => {
  if (!appState.roomCode) return;
  sfx.tap();
  try {
    await navigator.clipboard.writeText(appState.roomCode);
    setStatus(`ルームコード「${appState.roomCode}」をコピーしました！`);
  } catch {
    setStatus(`コード: ${appState.roomCode}`);
  }
});

els.btnCopyLink.addEventListener("click", async () => {
  if (!appState.roomCode) return;
  sfx.tap();
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${appState.roomCode}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    setStatus("招待URLをコピーしました！そのままLINE等に貼れます。");
  } catch {
    setStatus(`招待URL: ${inviteUrl}`);
  }
});

els.btnLeaveRoom.addEventListener("click", () => {
  sfx.tap();
  destroyActiveRealtime();
  if (appState.unsubscribe) {
    appState.unsubscribe();
    appState.unsubscribe = null;
  }
  appState.roomCode = null;
  appState.role = null;
  appState.roomData = { game: "none", players: {}, state: null };
  clearSession();
  els.roomCodeInput.value = "";
  renderAll();
  setStatus("部屋から退出しました。");
});

document.querySelectorAll(".game-card").forEach((btn) => {
  btn.addEventListener("click", async () => {
    if (!appState.roomCode) {
      setStatus("先に部屋を作成または入室してください。", true);
      return;
    }
    sfx.confirm();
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
  sfx.tap();
  destroyActiveRealtime();
  appState.roomData.game = "none";
  appState.roomData.state = null;
  renderAll();
  if (dbReady && appState.roomCode) {
    await setRoomGame(appState.roomCode, "none", null);
  }
});

/* ===== 別タブ・スリープ・オフライン復帰時の自動再同期 ===== */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    resyncCurrentRoom();
  }
});

window.addEventListener("online", () => {
  resyncCurrentRoom();
});

window.addEventListener("focus", () => {
  if (appState.roomCode && !appState.isConnected) {
    resyncCurrentRoom();
  }
});

/* ===== 起動処理 ===== */
updateSoundButton();
if (dbReady) {
  subscribeConnection((connected) => {
    updateConnectionUI(connected);
    if (connected && appState.roomCode) {
      fetchRoomOnce(appState.roomCode)
        .then((latest) => {
          if (!latest) return;
          appState.roomData = {
            game: latest.game || "none",
            players: latest.players || {},
            state: latest.state || null
          };
          renderAll();
        })
        .catch(() => {});
    }
  });
} else {
  updateConnectionUI(false);
}

renderAll();
tryAutoRestore();