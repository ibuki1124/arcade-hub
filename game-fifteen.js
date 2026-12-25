export function createInitialFifteenState() {
  return {
    round: 1,
    scores: { p1: 0, p2: 0 },
    carry: 0,
    picks: { p1: null, p2: null },
    lastRound: null,
    winner: null,
    reason: ""
  };
}

export function applyFifteenPick(state, role, cardNum) {
  const next = structuredClone(state);
  if (next.winner) return next;
  if (!next.picks) next.picks = { p1: null, p2: null };
  if (next.picks[role] !== null && next.picks[role] !== undefined) return next;

  next.picks[role] = cardNum;

  const p1 = next.picks.p1;
  const p2 = next.picks.p2;
  if (p1 === null || p1 === undefined || p2 === null || p2 === undefined) {
    return next;
  }

  // 両者選択完了：勝敗判定（1は5にだけ勝つジャイアントキリングあり）
  const pool = p1 + p2 + (next.carry ?? 0);
  let roundWinner = "draw";
  if (p1 !== p2) {
    if (p1 === 1 && p2 === 5) roundWinner = "p1";
    else if (p2 === 1 && p1 === 5) roundWinner = "p2";
    else roundWinner = p1 > p2 ? "p1" : "p2";
  }

  let summary = "";
  if (roundWinner === "draw") {
    next.carry = pool;
    summary = `両者「${p1}」で同数！呪い ${pool}pt が次ラウンドへキャリーオーバー！`;
  } else {
    const loser = roundWinner === "p1" ? "p2" : "p1";
    next.scores[loser] = (next.scores[loser] ?? 0) + pool;
    next.carry = 0;
    const giant = (p1 === 1 && p2 === 5) || (p2 === 1 && p1 === 5);
    summary = `${giant ? "💥下克上（1が5に勝利）！" : ""}P1:${p1} vs P2:${p2} → ${loser.toUpperCase()} に呪い +${pool}pt！`;

    if (next.scores[loser] >= 15) {
      next.winner = roundWinner;
      next.reason = `${loser.toUpperCase()} の呪いが15pt到達！`;
    }
  }

  next.lastRound = { round: next.round, p1, p2, winner: roundWinner, summary };
  next.picks = { p1: null, p2: null };
  if (!next.winner) {
    next.round += 1;
  }
  return next;
}

export function renderFifteenGame(container, { state, myRole, players, isCpuMode, onCommit }) {
  container.textContent = "";

  const header = document.createElement("div");
  header.className = "game-header-box";
  const h2 = document.createElement("h2");
  h2.className = "game-title-sm";
  h2.textContent = "15の呪い";

  const roundPill = document.createElement("span");
  roundPill.className = "turn-pill";
  roundPill.textContent = `R${state.round} / 場: +${state.carry ?? 0}pt`;
  header.append(h2, roundPill);

  const ruleHint = document.createElement("p");
  ruleHint.className = "panel-sub";
  ruleHint.textContent = "負けた方に合計ptを加算。先に15pt以上で敗北！（※1は5にだけ勝つ / 同数は持ち越し）";

  const scoreBoard = document.createElement("div");
  scoreBoard.className = "score-board";
  for (const role of ["p1", "p2"]) {
    const card = document.createElement("div");
    card.className = "score-card";
    const nameEl = document.createElement("div");
    nameEl.className = "muted-label";
    nameEl.textContent = `${role.toUpperCase()}: ${players?.[role]?.name || "未参加"}`;
    const valEl = document.createElement("div");
    valEl.className = "score-val";
    const sc = state.scores?.[role] ?? 0;
    valEl.textContent = `${sc} / 15`;
    if (sc >= 10) valEl.style.color = "var(--red-dark)";
    card.append(nameEl, valEl);
    scoreBoard.append(card);
  }

  container.append(header, ruleHint, scoreBoard);

  if (state.lastRound?.summary) {
    const logBox = document.createElement("div");
    logBox.className = "word-item";
    logBox.textContent = `R${state.lastRound.round}: ${state.lastRound.summary}`;
    container.append(logBox);
  }

  const myPick = state.picks?.[myRole];
  const oppRole = myRole === "p1" ? "p2" : "p1";
  const oppPicked = state.picks?.[oppRole] !== null && state.picks?.[oppRole] !== undefined;

  const statusLine = document.createElement("p");
  statusLine.className = "status-message";
  if (state.winner) {
    statusLine.textContent = "勝負あり！";
  } else if (myPick !== null && myPick !== undefined) {
    statusLine.textContent = isCpuMode
      ? `あなたは「${myPick}」をセット！CPUが思考中…`
      : `あなたは「${myPick}」を選択済み。相手の選択を待っています…`;
  } else if (oppPicked) {
    statusLine.textContent = "相手は選択済み！あなたのカードを選んでください！";
  } else {
    statusLine.textContent = "1〜5のカードから1枚選んでください";
  }
  container.append(statusLine);

  const hand = document.createElement("div");
  hand.className = "card-hand";
  for (let num = 1; num <= 5; num++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "num-card-btn";
    btn.textContent = String(num);
    const isSelected = myPick === num;
    if (isSelected) btn.classList.add("is-selected");
    btn.disabled = Boolean(state.winner) || (myPick !== null && myPick !== undefined);
    btn.addEventListener("click", () => {
      onCommit(applyFifteenPick(state, myRole, num));
    });
    hand.append(btn);
  }
  container.append(hand);

  if (state.winner) {
    const banner = document.createElement("div");
    banner.className = "result-banner";
    const winName = players?.[state.winner]?.name || state.winner.toUpperCase();
    banner.textContent = `🏆 勝者: ${winName}（${state.reason}）`;

    const rematchBtn = document.createElement("button");
    rematchBtn.type = "button";
    rematchBtn.className = "btn btn-primary btn-sm";
    rematchBtn.textContent = "もう一度遊ぶ";
    rematchBtn.addEventListener("click", () => onCommit(createInitialFifteenState()));

    banner.append(document.createElement("br"), rematchBtn);
    container.append(banner);
  }
}