import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  onValue,
  goOnline
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

let db = null;

export function initRealtimeDb(firebaseConfig) {
  const app = initializeApp(firebaseConfig);
  db = getDatabase(app);
  return db;
}

function ensureDb() {
  if (!db) {
    throw new Error("Firebase Realtime Database が初期化されていません。");
  }
  return db;
}

export async function createRoomInDb(roomCode, playerName) {
  const database = ensureDb();
  const roomRef = ref(database, `rooms/${roomCode}`);
  await set(roomRef, {
    game: "none",
    players: {
      p1: { name: playerName }
    },
    state: null,
    updatedAt: Date.now()
  });
}

export async function joinRoomInDb(roomCode, playerName) {
  const database = ensureDb();
  const roomRef = ref(database, `rooms/${roomCode}`);
  const snap = await get(roomRef);

  if (!snap.exists()) {
    return { ok: false, reason: "そのルームコードの部屋は見つかりませんでした。" };
  }

  const data = snap.val() || {};
  const players = data.players || {};

  if (players.p2 && players.p2.name) {
    return {
      ok: false,
      reason: "このルームはすでに満員です（P1・P2が参加中）。"
    };
  }

  await set(ref(database, `rooms/${roomCode}/players/p2`), {
    name: playerName
  });
  await update(roomRef, { updatedAt: Date.now() });
  return { ok: true };
}

export async function fetchRoomOnce(roomCode) {
  const database = ensureDb();
  const snap = await get(ref(database, `rooms/${roomCode}`));
  return snap.exists() ? snap.val() : null;
}

export async function setRoomGame(roomCode, game, state) {
  const database = ensureDb();
  await update(ref(database, `rooms/${roomCode}`), {
    game,
    state: state ?? null,
    updatedAt: Date.now()
  });
}

export async function updateGameState(roomCode, state) {
  const database = ensureDb();
  await update(ref(database, `rooms/${roomCode}`), {
    state: state ?? null,
    updatedAt: Date.now()
  });
}

export async function updateGameSubState(roomCode, subPath, partialData) {
  const database = ensureDb();
  const targetPath = subPath
    ? `rooms/${roomCode}/state/${subPath}`
    : `rooms/${roomCode}/state`;
  await update(ref(database, targetPath), partialData);
}

export function subscribeRoom(roomCode, onData) {
  const database = ensureDb();
  const roomRef = ref(database, `rooms/${roomCode}`);
  return onValue(roomRef, (snapshot) => {
    onData(snapshot.exists() ? snapshot.val() : null);
  });
}

export function subscribeConnection(onStatusChange) {
  const database = ensureDb();
  const connRef = ref(database, ".info/connected");
  return onValue(connRef, (snapshot) => {
    onStatusChange(Boolean(snapshot.val()));
  });
}

export function forceReconnect() {
  if (!db) return;
  try {
    goOnline(db);
  } catch (err) {
    console.warn("goOnline failed:", err);
  }
}