import { WORD_DICT } from "./word-data.js";

export const CPU_LEVELS = {
  easy: { id: "easy", label: "よわい", emoji: "🐣" },
  normal: { id: "normal", label: "ふつう", emoji: "🤖" },
  hard: { id: "hard", label: "つよい", emoji: "😈" }
};

export function getCpuName(level = "normal") {
  const info = CPU_LEVELS[level] || CPU_LEVELS.normal;
  return `${info.emoji} CPU(${info.label})`;
}

/* ==================== 1. ブラインド・マイン CPU ==================== */
export function chooseMineMove(state, cpuRole, level = "normal") {
  const closedIndices = [];
  state.cells.forEach((c, idx) => {
    if (!c.opened) closedIndices.push(idx);
  });
  if (closedIndices.length === 0) return { type: "pass" };

  const oppRole = cpuRole === "p1" ? "p2" : "p1";
  const myScore = state.scores?.[cpuRole] ?? 0;
  const oppScore = state.scores?.[oppRole] ?? 0;
  const passesLeft = state.passesLeft?.[cpuRole] ?? 0;
  const bombCount = state.bombs?.length ?? 3;
  const bombProb = bombCount / closedIndices.length;

  let passChance = 0;
  if (passesLeft > 0) {
    if (level === "easy") {
      passChance = bombProb > 0.38 ? 0.25 : 0.08;
    } else if (level === "normal") {
      if (bombProb >= 0.5) passChance = 0.72;
      else if (bombProb >= 0.35 && myScore >= oppScore) passChance = 0.45;
      else if (bombProb >= 0.28 && myScore > oppScore) passChance = 0.25;
    } else {
      // hard: 確率とスコア優位から戦略的にパスを使う（爆弾位置は見ない）
      if (bombProb >= 0.6) passChance = 0.95;
      else if (bombProb >= 0.42 && myScore >= oppScore) passChance = 0.78;
      else if (bombProb >= 0.3 && myScore > oppScore && passesLeft >= 2) passChance = 0.5;
      else if (closedIndices.length <= 5 && myScore >= oppScore) passChance = 0.85;
    }
  }

  if (passesLeft > 0 && Math.random() < passChance) {
    return { type: "pass" };
  }

  const pickIdx = closedIndices[Math.floor(Math.random() * closedIndices.length)];
  return { type: "open", index: pickIdx };
}

/* ==================== 2. 15の呪い CPU ==================== */
export function chooseFifteenCard(state, cpuRole, level = "normal") {
  const cards = [1, 2, 3, 4, 5];
  const oppRole = cpuRole === "p1" ? "p2" : "p1";
  const myCurse = state.scores?.[cpuRole] ?? 0;
  const oppCurse = state.scores?.[oppRole] ?? 0;
  const carry = state.carry ?? 0;

  if (level === "easy") {
    return cards[Math.floor(Math.random() * cards.length)];
  }

  // 重み付き心理戦（5が強いが1に負ける、キャリーが大きいほど高札or1の読み合いが激化）
  const weights = { 1: 14, 2: 18, 3: 24, 4: 24, 5: 20 };

  if (carry >= 4 || myCurse >= 9) {
    // 絶対に負けたくない場面：4・5、または相手の5を狩る1を重視
    weights[5] += 22;
    weights[4] += 18;
    weights[1] += level === "hard" ? 20 : 10;
    weights[2] -= 10;
  }

  if (oppCurse >= 10) {
    // 相手がリーチ：相手は5や4で逃げ切りを図りやすいので1と5で揺さぶる
    weights[1] += level === "hard" ? 24 : 12;
    weights[5] += 16;
    weights[4] += 10;
  }

  if (level === "hard" && state.lastRound) {
    // 相手の直前の手から心理傾向を読む（連続同じ手を避けやすい等）
    const oppLast = state.lastRound[oppRole];
    if (oppLast === 5) {
      weights[4] += 16; // 相手が次5を外す読みで4が強い
      weights[3] += 8;
    } else if (oppLast === 1) {
      weights[5] += 18; // 相手が1を使った直後は5が通りやすい
    }
  }

  const total = cards.reduce((sum, c) => sum + Math.max(1, weights[c]), 0);
  let r = Math.random() * total;
  for (const c of cards) {
    r -= Math.max(1, weights[c]);
    if (r <= 0) return c;
  }
  return 3;
}

/* ==================== 3. ワード・スナイパー CPU ==================== */
function hasDakuten(str) {
  return /[がぎぐげござじずぜぞだぢづでどばびぶべぼ]/.test(str);
}

export function matchesPromptRule(word, prompt) {
  if (!prompt || prompt.type === "free") return true;
  if (prompt.id === "len2") return word.length === 2;
  if (prompt.id === "len3") return word.length === 3;
  if (prompt.id === "len4") return word.length === 4;
  if (prompt.id === "len5plus") return word.length >= 5;
  if (prompt.id === "dakuten") return hasDakuten(word);
  if (prompt.id === "chouon") return word.includes("ー");
  return true;
}

export function chooseWordMove(state, level = "normal") {
  const requiredChar = state.requiredChar;
  const prompt = state.prompt;
  const used = new Set((state.history || []).map((h) => h.word));

  const validBase = WORD_DICT.filter(
    (entry) =>
      entry.w.startsWith(requiredChar) &&
      !entry.w.endsWith("ん") &&
      !used.has(entry.w)
  );

  // お題に完全一致する候補
  const strictMatches = validBase.filter((entry) => {
    if (!prompt || prompt.type === "free") return true;
    if (prompt.type === "rule") return matchesPromptRule(entry.w, prompt);
    if (prompt.type === "tag") return Array.isArray(entry.tags) && entry.tags.includes(prompt.tag);
    return true;
  });

  // 難易度による「思いつかない（ギブアップ）」演出確率
  const failProb = level === "easy" ? 0.24 : level === "normal" ? 0.08 : 0.02;
  if (Math.random() < failProb) {
    return { giveUp: true };
  }

  let pool = strictMatches;
  if (pool.length === 0) {
    // タグ一致が辞書にない場合のみ、ルール違反でなければフォールバック（easyは詰まりやすく）
    if (prompt?.type === "tag" && level !== "easy" && validBase.length > 0) {
      pool = validBase;
    } else {
      return { giveUp: true };
    }
  }

  // hardは相手が返しにくい語（濁音・ら行・る・ぬ等終わり）を少し優先
  if (level === "hard" && pool.length > 1) {
    const tricky = pool.filter((e) => /[るぬぐづぶぱぴぷぺぽ]$/.test(e.w));
    if (tricky.length > 0 && Math.random() < 0.65) {
      pool = tricky;
    }
  }

  const chosen = pool[Math.floor(Math.random() * pool.length)];
  return { giveUp: false, word: chosen.w };
}

/* ==================== 4. ぷよテトVS リアルタイム CPU ==================== */
function simulateTetrisPlacement(engine, type, x, rot) {
  let y = engine.active.y;
  if (!engine.canPlace(type, x, y, rot)) {
    if (!engine.canPlace(type, x, 0, rot)) return null;
    y = 0;
  }
  while (engine.canPlace(type, x, y + 1, rot)) {
    y += 1;
  }

  const h = engine.grid.length;
  const w = engine.grid[0].length;
  const grid = engine.grid.map((row) => row.slice());
  for (const [cx, cy] of engine.getCells(type, x, y, rot)) {
    if (cy >= 0 && cy < h && cx >= 0 && cx < w) {
      grid[cy][cx] = type;
    }
  }

  let linesCleared = 0;
  for (let r = h - 1; r >= 0; r--) {
    if (grid[r].every((v) => v !== 0)) {
      grid.splice(r, 1);
      grid.unshift(Array(w).fill(0));
      linesCleared += 1;
      r += 1;
    }
  }

  const heights = Array(w).fill(0);
  let holes = 0;
  for (let col = 0; col < w; col++) {
    let seenBlock = false;
    for (let row = 0; row < h; row++) {
      if (grid[row][col] !== 0) {
        if (!seenBlock) {
          heights[col] = h - row;
          seenBlock = true;
        }
      } else if (seenBlock) {
        holes += 1;
      }
    }
  }

  const aggHeight = heights.reduce((a, b) => a + b, 0);
  const maxHeight = Math.max(...heights);
  let bumpiness = 0;
  for (let col = 0; col < w - 1; col++) {
    bumpiness += Math.abs(heights[col] - heights[col + 1]);
  }

  const lineBonus =
    linesCleared === 4 ? 14 : linesCleared === 3 ? 6.5 : linesCleared === 2 ? 3.2 : linesCleared === 1 ? 1.1 : 0;
  const score =
    lineBonus -
    aggHeight * 0.42 -
    holes * 5.2 -
    bumpiness * 0.32 -
    (maxHeight > 14 ? (maxHeight - 14) * 3.5 : 0);

  return { x, rot, score };
}

function planTetrisMove(engine, level) {
  if (!engine.active) return null;
  const type = engine.active.type;
  const candidates = [];
  for (let rot = 0; rot < 4; rot++) {
    for (let x = -2; x < 10; x++) {
      const res = simulateTetrisPlacement(engine, type, x, rot);
      if (res) candidates.push(res);
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);

  if (level === "easy" && candidates.length > 3 && Math.random() < 0.5) {
    return candidates[Math.floor(Math.random() * Math.min(6, candidates.length))];
  }
  if (level === "normal" && candidates.length > 1 && Math.random() < 0.22) {
    return candidates[Math.min(1, candidates.length - 1)];
  }
  return candidates[0];
}

function applyPuyoGravityCopy(grid) {
  const h = grid.length;
  const w = grid[0].length;
  for (let x = 0; x < w; x++) {
    let wy = h - 1;
    for (let y = h - 1; y >= 0; y--) {
      if (grid[y][x] !== 0) {
        const v = grid[y][x];
        grid[y][x] = 0;
        grid[wy][x] = v;
        wy -= 1;
      }
    }
  }
}

function countPuyoChainsCopy(grid) {
  const h = grid.length;
  const w = grid[0].length;
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  let chains = 0;
  let cleared = 0;

  while (true) {
    const visited = Array.from({ length: h }, () => Array(w).fill(false));
    const toClear = [];
    for (let y = 1; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = grid[y][x];
        if (c < 1 || c > 4 || visited[y][x]) continue;
        const q = [[x, y]];
        const cells = [];
        visited[y][x] = true;
        while (q.length) {
          const [cx, cy] = q.shift();
          cells.push([cx, cy]);
          for (const [dx, dy] of dirs) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx >= 0 && nx < w && ny >= 1 && ny < h && !visited[ny][nx] && grid[ny][nx] === c) {
              visited[ny][nx] = true;
              q.push([nx, ny]);
            }
          }
        }
        if (cells.length >= 4) {
          toClear.push(...cells);
        }
      }
    }
    if (toClear.length === 0) break;
    chains += 1;
    cleared += toClear.length;
    for (const [cx, cy] of toClear) {
      grid[cy][cx] = 0;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 0 && nx < w && ny >= 1 && ny < h && grid[ny][nx] === 9) {
          grid[ny][nx] = 0;
        }
      }
    }
    applyPuyoGravityCopy(grid);
  }
  return { chains, cleared };
}

function planPuyoMove(engine, level) {
  if (!engine.active) return null;
  const { main, sub } = engine.active;
  const h = engine.grid.length;
  const w = engine.grid[0].length;
  const candidates = [];

  for (let rot = 0; rot < 4; rot++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = engine.getSubPos(x, 1, rot);
      if (sx < 0 || sx >= w) continue;

      const grid = engine.grid.map((row) => row.slice());
      // 落下順（下にいる方から先に落とす）
      const order =
        rot === 2
          ? [[sx, sub], [x, main]]
          : [[x, main], [sx, sub]];

      let overflow = false;
      for (const [col, color] of order) {
        let placed = false;
        for (let y = h - 1; y >= 0; y--) {
          if (grid[y][col] === 0) {
            grid[y][col] = color;
            placed = true;
            break;
          }
        }
        if (!placed) overflow = true;
      }
      if (overflow) continue;

      const { chains, cleared } = countPuyoChainsCopy(grid);

      // 残った盤面の同色連結数と高さバランスを評価
      let adjPairs = 0;
      const heights = Array(w).fill(0);
      for (let col = 0; col < w; col++) {
        for (let y = 1; y < h; y++) {
          if (grid[y][col] !== 0) {
            if (heights[col] === 0) heights[col] = h - y;
            const c = grid[y][col];
            if (c >= 1 && c <= 4) {
              if (col + 1 < w && grid[y][col + 1] === c) adjPairs += 1;
              if (y + 1 < h && grid[y + 1][col] === c) adjPairs += 1;
            }
          }
        }
      }

      const maxH = Math.max(...heights);
      const centerH = heights[2]; // 3列目（×マーク）
      const dangerMode = maxH >= 8 || engine.pendingGarbage >= 6;

      let score =
        chains * chains * (dangerMode ? 28 : 18) +
        cleared * 2.5 +
        adjPairs * (dangerMode ? 1.5 : 3.4) -
        centerH * 2.6 -
        (maxH >= 10 ? (maxH - 9) * 10 : 0);

      // ×列を塞ぐ手は大減点
      if (grid[1][2] !== 0) score -= 500;

      candidates.push({ x, rot, score });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);

  if (level === "easy" && candidates.length > 3 && Math.random() < 0.5) {
    return candidates[Math.floor(Math.random() * Math.min(6, candidates.length))];
  }
  if (level === "normal" && candidates.length > 1 && Math.random() < 0.22) {
    return candidates[Math.min(1, candidates.length - 1)];
  }
  return candidates[0];
}

export class PuyotetCpuController {
  constructor(engine, mode, level = "normal") {
    this.engine = engine;
    this.mode = mode;
    this.level = level;
    this.plan = null;
    this.lastActiveRef = null;
    this.stepAcc = 0;
    this.stepInterval =
      level === "easy" ? 410 : level === "normal" ? 210 : 105;
  }

  tick(dt) {
    if (!this.engine || this.engine.phase !== "falling" || !this.engine.active) {
      this.plan = null;
      this.lastActiveRef = null;
      return;
    }

    if (this.engine.active !== this.lastActiveRef) {
      this.lastActiveRef = this.engine.active;
      this.plan =
        this.mode === "tetris"
          ? planTetrisMove(this.engine, this.level)
          : planPuyoMove(this.engine, this.level);
      this.stepAcc = 0;
    }

    this.stepAcc += dt;
    if (this.stepAcc < this.stepInterval) return;
    this.stepAcc -= this.stepInterval;

    if (!this.plan) {
      this.engine.softDrop();
      return;
    }

    const cur = this.engine.active;
    if (cur.rot !== this.plan.rot) {
      const diff = (this.plan.rot - cur.rot + 4) % 4;
      const rotated = this.engine.rotate(diff === 3 ? -1 : 1);
      if (!rotated) {
        // 回転できない位置なら横移動を優先
        if (cur.x < this.plan.x) this.engine.move(1);
        else if (cur.x > this.plan.x) this.engine.move(-1);
        else this.engine.softDrop();
      }
      return;
    }

    if (cur.x < this.plan.x) {
      if (!this.engine.move(1)) this.engine.softDrop();
      return;
    }
    if (cur.x > this.plan.x) {
      if (!this.engine.move(-1)) this.engine.softDrop();
      return;
    }

    // 目標位置に到達したら落下
    if (this.level === "hard") {
      this.engine.hardDrop();
    } else if (this.level === "normal" && Math.random() < 0.65) {
      this.engine.hardDrop();
    } else {
      this.engine.softDrop();
    }
  }
}