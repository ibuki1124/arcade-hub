export function createInitialFifteenState() {
  return {
    round: 1,
    maxRounds: 5,
    pot: 1,
    picks: { p1: null, p2: null },
    usedCards: { p1: [], p2: [] },
    scores: { p1: 0, p2: 0 },
    lastResult: null,
    winner: null
  };
}

export function renderFifteenGame(container, { state, myRole, players, onCommit }) {
  container.textContent = "";

  const safeState = {
    round: Number(state?.round ?? 1),
    maxRounds: Number(state?.maxRounds ?? 5),
    pot: Number(state?.pot ?? 1),
    picks: {
      p1: state?.picks?.p1 ?? null,
      p2: state?.picks?.p2 ?? null
    },
    usedCards: {
      p1: Array.isArray(state?.usedCards?.p1) ? state.usedCards.p1 : [],
      p2: Array.isArray(state?.usedCards?.p2) ? state.usedCards.p2 : []
    },
    scores: {
      p1: Number(state?.scores?.p1 ?? 0),
      p2: Number(state?.scores?.p2 ?? 0)
    },
    lastResult: state?.lastResult ?? null,
    winner: state?.winner ?? null
  };

  const header = document.createElement("div");
  header.className = "game-header-box";
  const h2 = document.createElement("h2");
  h2.className = "game-title-sm";
  h2.textContent = `15の呪い（${Math.min(safeState.round, safeState.maxRounds)}/${safeState.maxRounds}R）`;
  const potEl = document.createElement("span");
  potEl.className = "turn-pill is-my-turn";
  potEl.textContent = `場: ${safeState.pot} pt`;
  header.append(h2, potEl);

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
    valEl.textContent = `${safeState.scores?.[role] ?? 0} pt`;
    card.append(nameEl, valEl);
    scoreBoard.append(card);
  }

  const info = document.createElement("p");
  info.className = "panel-sub";
  const myPick = safeState.picks?.[myRole];
  const oppRole = myRole === "p1" ? "p2" : "p1";
  const oppPicked = safeState.picks?.[oppRole] !== null && safeState.picks?.[oppRole] !== undefined;

  if (safeState.winner) {
    info.textContent = "全5ラウンド終了！";
  } else if (myPick !== null && myPick !== undefined && !oppPicked) {
    info.textContent = `あなたは「${myPick}」を選択中。相手の選択を待っています...`;
  } else if (myPick === null || myPick === undefined) {
    info.textContent = "1〜5から1枚選んでください（同数なら次ラウンドへ持ち越し）。";
  }

  const hand = document.createElement("div");
  hand.className = "card-hand";
  const used = safeState.usedCards?.[myRole] || [];

  for (let num = 1; num <= 5; num++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "num-card-btn";
    btn.textContent = String(num);
    const isUsed = used.includes(num);
    const isChosen = myPick === num;
    if (isChosen) btn.classList.add("is-selected");
    btn.disabled = Boolean(safeState.winner) || isUsed || isChosen;

    btn.addEventListener("click", () => {
      const next = structuredClone(safeState);
      next.picks = {
        p1: next.picks?.p1 ?? null,
        p2: next.picks?.p2 ?? null
      };
      next.usedCards = {
        p1: Array.isArray(next.usedCards?.p1) ? next.usedCards.p1 : [],
        p2: Array.isArray(next.usedCards?.p2) ? next.usedCards.p2 : []
      };
      next.scores = {
        p1: Number(next.scores?.p1 ?? 0),
        p2: Number(next.scores?.p2 ?? 0)
      };
      next.pot = Number(next.pot ?? 1);
      next.round = Number(next.round ?? 1);
      next.maxRounds = Number(next.maxRounds ?? 5);

      next.picks[myRole] = num;

      if (next.picks.p1 !== null && next.picks.p2 !== null) {
        const c1 = next.picks.p1;
        const c2 = next.picks.p2;
        next.usedCards.p1.push(c1);
        next.usedCards.p2.push(c2);

        if (c1 === c2) {
          next.lastResult = `引き分け（両方 ${c1}）！${next.pot} pt がキャリーオーバー！`;
          next.pot += 1;
        } else if (c1 > c2) {
          next.scores.p1 += next.pot;
          next.lastResult = `P1(${c1}) > P2(${c2}) → P1 が ${next.pot} pt 獲得！`;
          next.pot = 1;
        } else {
          next.scores.p2 += next.pot;
          next.lastResult = `P2(${c2}) > P1(${c1}) → P2 が ${next.pot} pt 獲得！`;
          next.pot = 1;
        }

        next.picks = { p1: null, p2: null };

        if (next.round >= next.maxRounds) {
          if (next.scores.p1 === next.scores.p2) {
            next.winner = "draw";
          } else {
            next.winner = next.scores.p1 > next.scores.p2 ? "p1" : "p2";
          }
        } else {
          next.round += 1;
        }
      }

      onCommit(next);
    });

    hand.append(btn);
  }

  container.append(header, scoreBoard, info, hand);

  if (safeState.lastResult) {
    const lastBox = document.createElement("div");
    lastBox.className = "word-item";
    lastBox.textContent = `直前の結果: ${safeState.lastResult}`;
    container.append(lastBox);
  }

  if (safeState.winner) {
    const banner = document.createElement("div");
    banner.className = "result-banner";
    banner.textContent =
      safeState.winner === "draw"
        ? "引き分け！"
        : `勝者: ${players?.[safeState.winner]?.name || safeState.winner.toUpperCase()}`;

    const rematchBtn = document.createElement("button");
    rematchBtn.type = "button";
    rematchBtn.className = "btn btn-primary btn-sm";
    rematchBtn.style.marginTop = "8px";
    rematchBtn.textContent = "もう一度遊ぶ";
    rematchBtn.addEventListener("click", () => onCommit(createInitialFifteenState()));

    banner.append(document.createElement("br"), rematchBtn);
    container.append(banner);
  }
}