import { sanitizeWordInput } from "./security.js";

const TOPICS = [
  "条件なし（自由）",
  "3文字以上",
  "4文字以上",
  "ジャンル：食べ物・飲み物",
  "ジャンル：動物・生き物"
];

function pickTopic() {
  return TOPICS[Math.floor(Math.random() * TOPICS.length)];
}

function getLastCharForShiritori(word) {
  const trimmed = word.trim();
  if (!trimmed) return "";
  const last = trimmed[trimmed.length - 1];
  const smallMap = {
    "ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お",
    "ゃ": "や", "ゅ": "ゆ", "ょ": "よ", "っ": "つ", "ー": ""
  };
  if (last === "ー" && trimmed.length >= 2) {
    const prev = trimmed[trimmed.length - 2];
    return smallMap[prev] || prev;
  }
  return smallMap[last] || last;
}

export function createInitialWordState() {
  return {
    turn: "p1",
    topic: pickTopic(),
    requiredStart: "",
    history: [],
    usedWords: [],
    loser: null,
    loseReason: ""
  };
}

export function renderWordGame(container, { state, myRole, players, onCommit }) {
  container.textContent = "";

  const safeState = {
    turn: state?.turn === "p2" ? "p2" : "p1",
    topic: typeof state?.topic === "string" && state.topic ? state.topic : pickTopic(),
    requiredStart: typeof state?.requiredStart === "string" ? state.requiredStart : "",
    history: Array.isArray(state?.history)
      ? state.history
      : state?.history && typeof state.history === "object"
        ? Object.values(state.history)
        : [],
    usedWords: Array.isArray(state?.usedWords)
      ? state.usedWords
      : state?.usedWords && typeof state.usedWords === "object"
        ? Object.values(state.usedWords)
        : [],
    loser: state?.loser ?? null,
    loseReason: typeof state?.loseReason === "string" ? state.loseReason : ""
  };

  const header = document.createElement("div");
  header.className = "game-header-box";
  const h2 = document.createElement("h2");
  h2.className = "game-title-sm";
  h2.textContent = "ワード・スナイパー";
  const turnText = document.createElement("span");
  turnText.className = "turn-pill";
  turnText.textContent = `手番: ${players?.[safeState.turn]?.name || safeState.turn.toUpperCase()}`;
  header.append(h2, turnText);

  const promptBox = document.createElement("div");
  promptBox.className = "prompt-box";
  const topicEl = document.createElement("div");
  topicEl.style.fontWeight = "700";
  topicEl.textContent = `今回のお題: ${safeState.topic}`;
  const reqEl = document.createElement("div");
  reqEl.className = "muted-label";
  reqEl.style.marginTop = "4px";
  reqEl.textContent = safeState.requiredStart
    ? `「${safeState.requiredStart}」から始まる言葉を入力（末尾「ん」はNG）`
    : "最初の言葉を入力してください（末尾「ん」はNG）";
  promptBox.append(topicEl, reqEl);

  const form = document.createElement("div");
  form.className = "join-row";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "text-input";
  input.maxLength = 24;
  input.placeholder = "言葉を入力";
  input.disabled = Boolean(safeState.loser) || safeState.turn !== myRole;

  const sendBtn = document.createElement("button");
  sendBtn.type = "button";
  sendBtn.className = "btn btn-primary";
  sendBtn.textContent = "送信";
  sendBtn.disabled = Boolean(safeState.loser) || safeState.turn !== myRole;

  const errMsg = document.createElement("p");
  errMsg.className = "status-message";

  const submitWord = () => {
    const word = sanitizeWordInput(input.value);
    if (!word) {
      errMsg.textContent = "言葉を入力してください。";
      return;
    }
    if (word.endsWith("ん") || word.endsWith("ン")) {
      const next = structuredClone(safeState);
      next.loser = myRole;
      next.loseReason = `「${word}」の語尾が「ん」になりました！`;
      onCommit(next);
      return;
    }
    if (safeState.usedWords.includes(word)) {
      errMsg.textContent = `「${word}」はすでに使われています。`;
      return;
    }
    if (safeState.requiredStart && !word.startsWith(safeState.requiredStart)) {
      errMsg.textContent = `「${safeState.requiredStart}」から始まる言葉にしてください。`;
      return;
    }
    if (safeState.topic === "3文字以上" && word.length < 3) {
      errMsg.textContent = "3文字以上で入力してください。";
      return;
    }
    if (safeState.topic === "4文字以上" && word.length < 4) {
      errMsg.textContent = "4文字以上で入力してください。";
      return;
    }

    const next = structuredClone(safeState);
    next.usedWords = [...next.usedWords, word];
    next.history = [
      {
        by: players?.[myRole]?.name || myRole.toUpperCase(),
        word
      },
      ...next.history
    ];
    next.requiredStart = getLastCharForShiritori(word);
    next.topic = pickTopic();
    next.turn = myRole === "p1" ? "p2" : "p1";
    onCommit(next);
  };

  sendBtn.addEventListener("click", submitWord);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitWord();
  });

  form.append(input, sendBtn);

  const historyList = document.createElement("div");
  historyList.className = "word-history";
  for (const item of safeState.history) {
    if (!item || typeof item !== "object") continue;
    const row = document.createElement("div");
    row.className = "word-item";
    row.textContent = `${item.by || "不明"}: ${item.word || ""}`;
    historyList.append(row);
  }

  container.append(header, promptBox, form, errMsg, historyList);

  if (safeState.loser) {
    const winner = safeState.loser === "p1" ? "p2" : "p1";
    const banner = document.createElement("div");
    banner.className = "result-banner";
    banner.textContent = `勝者: ${players?.[winner]?.name || winner.toUpperCase()}（${safeState.loseReason}）`;

    const rematchBtn = document.createElement("button");
    rematchBtn.type = "button";
    rematchBtn.className = "btn btn-primary btn-sm";
    rematchBtn.style.marginTop = "8px";
    rematchBtn.textContent = "もう一度遊ぶ";
    rematchBtn.addEventListener("click", () => onCommit(createInitialWordState()));

    banner.append(document.createElement("br"), rematchBtn);
    container.append(banner);
  }
}