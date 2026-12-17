export function createInitialMineState() {
  const indices = Array.from({ length: 16 }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const bombs = indices.slice(0, 3);

  return {
    cells: Array.from({ length: 16 }, () => ({ opened: false, by: null })),
    bombs,
    scores: { p1: 0, p2: 0 },
    passesLeft: { p1: 2, p2: 2 },
    turn: "p1",
    winner: null,
    reason: ""
  };
}

export function renderMineGame(container, { state, myRole, players, onCommit }) {
  container.textContent = "";

  const header = document.createElement("div");
  header.className = "game-header-box";
  const h2 = document.createElement("h2");
  h2.className = "game-title-sm";
  h2.textContent = "ブラインド・マイン";

  const passBtn = document.createElement("button");
  passBtn.type = "button";
  passBtn.className = "btn btn-secondary btn-sm";
  const myPassLeft = state.passesLeft?.[myRole] ?? 0;
  passBtn.textContent = `パス（残${myPassLeft}）`;
  passBtn.disabled = Boolean(state.winner) || state.turn !== myRole || myPassLeft <= 0;
  passBtn.addEventListener("click", () => {
    const next = structuredClone(state);
    next.passesLeft[myRole] -= 1;
    next.turn = myRole === "p1" ? "p2" : "p1";
    onCommit(next);
  });

  header.append(h2, passBtn);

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
    valEl.textContent = `${state.scores?.[role] ?? 0} pt`;
    card.append(nameEl, valEl);
    scoreBoard.append(card);
  }

  const grid = document.createElement("div");
  grid.className = "mine-grid";

  state.cells.forEach((cell, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mine-cell";
    const isBomb = state.bombs.includes(idx);

    if (cell.opened || state.winner) {
      btn.disabled = true;
      if (isBomb) {
        btn.classList.add("is-bomb");
        btn.textContent = "💣";
      } else if (cell.opened) {
        btn.classList.add("is-safe");
        btn.textContent = "✓";
      } else {
        btn.textContent = "・";
      }
    } else {
      btn.textContent = "?";
      btn.disabled = Boolean(state.winner) || state.turn !== myRole;
      btn.addEventListener("click", () => {
        const next = structuredClone(state);
        next.cells[idx].opened = true;
        next.cells[idx].by = myRole;

        if (isBomb) {
          next.winner = myRole === "p1" ? "p2" : "p1";
          next.reason = `${players?.[myRole]?.name || myRole} が爆弾を踏みました！`;
        } else {
          next.scores[myRole] += 1;
          const safeOpenedCount = next.cells.filter(
            (c, i) => c.opened && !next.bombs.includes(i)
          ).length;
          if (safeOpenedCount >= 13) {
            if (next.scores.p1 === next.scores.p2) {
              next.winner = "draw";
              next.reason = "セーフ全開放・同点のため引き分け！";
            } else {
              next.winner = next.scores.p1 > next.scores.p2 ? "p1" : "p2";
              next.reason = "セーフ全開放！スコアが高い方の勝利！";
            }
          } else {
            next.turn = myRole === "p1" ? "p2" : "p1";
          }
        }
        onCommit(next);
      });
    }

    grid.append(btn);
  });

  container.append(header, scoreBoard, grid);

  if (state.winner) {
    const banner = document.createElement("div");
    banner.className = "result-banner";
    const winLabel =
      state.winner === "draw"
        ? "引き分け"
        : `勝者: ${players?.[state.winner]?.name || state.winner.toUpperCase()}`;
    banner.textContent = `${winLabel}（${state.reason}）`;

    const rematchBtn = document.createElement("button");
    rematchBtn.type = "button";
    rematchBtn.className = "btn btn-primary btn-sm";
    rematchBtn.style.marginTop = "8px";
    rematchBtn.textContent = "もう一度遊ぶ";
    rematchBtn.addEventListener("click", () => onCommit(createInitialMineState()));

    banner.append(document.createElement("br"), rematchBtn);
    container.append(banner);
  }
}