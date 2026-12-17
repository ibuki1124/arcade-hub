import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  onValue
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

let db = null;

export function initRealtimeDb(firebaseConfig) {
  if (!firebaseConfig?.databaseURL) {
    throw new Error("databaseURL が未設定です。");
  }
  const cleanConfig = {
    ...firebaseConfig,
    databaseURL: firebaseConfig.databaseURL.replace(/\/+$/, "")
  };
  const app = initializeApp(cleanConfig);
  db = getDatabase(app);
  return db;
}

export async function createRoomInDb(roomCode, p1Name) {
  const roomRef = ref(db, `rooms/${roomCode}`);
  await set(roomRef, {
    createdAt: Date.now(),
    game: "none",
    players: {
      p1: { name: p1Name }
    },
    state: null
  });
}

export async function joinRoomInDb(roomCode, p2Name) {
  const roomRef = ref(db, `rooms/${roomCode}`);
  const snap = await get(roomRef);
  if (!snap.exists()) {
    return { ok: false, reason: "ルームが見つかりません。" };
  }
  const data = snap.val();
  if (data.players?.p2?.name && data.players.p2.name !== p2Name) {
    return { ok: false, reason: "このルームはすでに2人参加中です。" };
  }
  await update(ref(db, `rooms/${roomCode}/players/p2`), {
    name: p2Name
  });
  return { ok: true };
}

export async function setRoomGame(roomCode, gameKey, initialState = null) {
  await update(ref(db, `rooms/${roomCode}`), {
    game: gameKey,
    state: initialState
  });
}

export async function updateGameState(roomCode, nextState) {
  await set(ref(db, `rooms/${roomCode}/state`), nextState);
}

export function subscribeRoom(roomCode, callback) {
  const roomRef = ref(db, `rooms/${roomCode}`);
  return onValue(roomRef, (snap) => {
    callback(snap.exists() ? snap.val() : null);
  });
}