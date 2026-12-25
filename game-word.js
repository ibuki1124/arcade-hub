import { WORD_PROMPTS, START_WORDS } from "./word-data.js";
import { matchesPromptRule } from "./cpu-ai.js";

const SMALL_TO_LARGE = {
  ぁ: "あ", ぃ: "い", ぅ: "う", ぇ: "え", ぉ: "お",
  ゃ: "や", ゅ: "ゆ", ょ: "よ", っ: "つ", ゎ: "わ"
};

export function toHiragana(input) {
  return String(input || "")
    .trim()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[^ぁ-んー]/g, "");
}

export function getNextRequiredChar(word) {
  let clean = word;
  while (clean.endsWith("ー") && clean.length > 1) {
    clean = clean.slice(0, -1);
  }
  const last = clean[clean.length - 1] || "り";
  return SMALL_TO_LARGE[last] || last;
}

function pickRandomPrompt(prevId = null) {
  const candidates = WORD_PROMPTS.filter((p) => p.id !== prevId);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function createInitialWordState() {
  const firstWord = START_WORDS[Math.floor(Math.random() * START_WORDS.length)];
  const prompt = pickRandomPrompt();
  return {
    turn: "p1",
    requiredChar: getNextRequiredChar(firstWord),
    prompt,
    history: [{ by: "sys", word: firstWord, promptLabel: "スタート語" }],
    loser: null,
    loseReason: ""
  };
}

export function applyWordAnswer(state, role, rawInput) {
  const word = toHiragana(rawInput);
  if (!word || word.length < 2) {
    return { ok: false, error: "ひらがな2文字以上で入力してください。" };
  }
  if (!word.startsWith(state.requiredChar)) {
    return { ok: false, error: `「${state.requiredChar}」から始まる言葉を入力してください。` };
  }
  const used = new Set((state.history || []).map((h) => h.word));
  if (used.has(word)) {
    return { ok: false, error: `「${word}」はすでに使われています！` };
  }
  if (state.prompt?.type === "rule" && !matchesPromptRule(word, state.prompt)) {
    return { ok: false, error: `お題「${state.prompt.label}」の条件に合っていません！` };
  }

  const next = structuredClone(state);
  next.history = next.history || [];
  next.history.unshift({
    by: role,
    word,
    promptLabel: state.prompt?.label || "フリー"
  });

  if (word.endsWith("ん")) {
    next.loser = role;
    next.loseReason = `「${word}」で「ん」がついてしまいました！`;
    return { ok: true, state: next };
  }

  next.requiredChar = getNextRequiredChar(word);
  next.prompt = pickRandomPrompt(state.prompt?.id);
  next.turn = role === "p1" ? "p2" : "p1";
  return { ok: true, state: next };
}

export function applyWordGiveUp(state, role, customReason = "") {
  const next = structuredClone(state);
  next.loser = role;
  next.loseReason = customReason || "言葉が思いつかずギブアップ！";
  return next;
}

export function renderWordGame(container, { state, myRole, players, isCpuMode, onCommit }) {
  container.textContent = "";

  const header = document.createElement("div");
  header.className = "game-header-box";
  const h2 = document.createElement("h2");
  h2.className = "game-title-sm";
  h2.textContent = "ワード・スナイパー";

  const countBadge = document.createElement("span");
  countBadge.className = "turn-pill";
  countBadge.textContent = `ラリー: ${Math.max(0, (state.history?.length || 1) - 1)}回`;
  header.append(h2, countBadge);

  const promptBox = document.createElement("div");
  promptBox.className = "prompt-box";
  const promptTag = document.createElement("div");
  promptTag.className = "word-prompt-tag";
  promptTag.textContent = `今回のお題（全${WORD_PROMPTS.length}種）`;

  const promptTitle = document.createElement("div");
  promptTitle.className = "word-prompt-title";
  promptTitle.textContent = `「${state.requiredChar}」から始まる【${state.prompt?.label || "フリー"}】`;

  const promptHint = document.createElement("div");
  promptHint.className = "muted-label";
  promptHint.style.marginTop = "4px";
  promptHint.textContent = state.prompt?.hint || "";

  promptBox.append(promptTag, promptTitle, promptHint);
  container.append(header, promptBox);

  const isMyTurn = state.turn === myRole && !state.loser;

  const formRow = document.createElement("div");
  formRow.className = "join-row";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "text-input";
  input.placeholder = isMyTurn
    ? `「${state.requiredChar}」から始まる言葉（ひらがな）`
    : isCpuMode && !state.loser
      ? "🤖 CPUが言葉を考えています…"
      : "相手の入力を待っています…";
  input.disabled = !isMyTurn;

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "btn btn-primary";
  submitBtn.textContent = "送信";
  submitBtn.disabled = !isMyTurn;

  const errorMsg = document.createElement("p");
  errorMsg.className = "status-message is-error";
  errorMsg.style.margin = "0";

  const handleSubmit = () => {
    const res = applyWordAnswer(state, myRole, input.value);
    if (!res.ok) {
      errorMsg.textContent = res.error;
      return;
    }
    errorMsg.textContent = "";
    onCommit(res.state);
  };

  submitBtn.addEventListener("click", handleSubmit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  });

  formRow.append(input, submitBtn);
  container.append(formRow, errorMsg);

  if (isMyTurn) {
    const giveUpWrap = document.createElement("div");
    giveUpWrap.style.display = "flex";
    giveUpWrap.style.justifyContent = "flex-end";
    const giveUpBtn = document.createElement("button");
    giveUpBtn.type = "button";
    giveUpBtn.className = "btn btn-danger-outline btn-sm";
    giveUpBtn.textContent = "思いつかない（ギブアップ）";
    giveUpBtn.addEventListener("click", () => {
      onCommit(applyWordGiveUp(state, myRole));
    });
    giveUpWrap.append(giveUpBtn);
    container.append(giveUpWrap);
  }

  const historyEl = document.createElement("div");
  historyEl.className = "word-history";
  for (const item of state.history || []) {
    const row = document.createElement("div");
    row.className = "word-item";
    const who =
      item.by === "sys"
        ? "START"
        : players?.[item.by]?.name || item.by.toUpperCase();
    row.textContent = `${who}: 「${item.word}」 (${item.promptLabel || "フリー"})`;
    historyEl.append(row);
  }
  container.append(historyEl);

  if (state.loser) {
    const winnerRole = state.loser === "p1" ? "p2" : "p1";
    const winnerName = players?.[winnerRole]?.name || winnerRole.toUpperCase();
    const loserName = players?.[state.loser]?.name || state.loser.toUpperCase();

    const banner = document.createElement("div");
    banner.className = "result-banner";
    banner.textContent = `🏆 勝者: ${winnerName}！（${loserName}: ${state.loseReason}）`;

    const rematchBtn = document.createElement("button");
    rematchBtn.type = "button";
    rematchBtn.className = "btn btn-primary btn-sm";
    rematchBtn.textContent = "もう一度遊ぶ";
    rematchBtn.addEventListener("click", () => onCommit(createInitialWordState()));

    banner.append(document.createElement("br"), rematchBtn);
    container.append(banner);
  }
}