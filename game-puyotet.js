import { PuyotetCpuController } from "./cpu-ai.js";

const PUYO_W = 6;
const PUYO_H = 13;
const PUYO_COLORS = {
  1: { fill: "#ef4444", hi: "#fca5a5", eye: "#7f1d1d" },
  2: { fill: "#2563eb", hi: "#93c5fd", eye: "#1e3a8a" },
  3: { fill: "#10b981", hi: "#6ee7b7", eye: "#064e3b" },
  4: { fill: "#eab308", hi: "#fef08a", eye: "#713f12" },
  9: { fill: "#d6d3d1", hi: "#ffffff", eye: "#57534e" }
};

const TET_W = 10;
const TET_H = 22;
const TET_COLORS = {
  1: "#06b6d4",
  2: "#facc15",
  3: "#a855f7",
  4: "#22c55e",
  5: "#ef4444",
  6: "#3b82f6",
  7: "#f97316",
  8: "#78716c"
};

const TET_SHAPES = {
  1: [
    [[0,1],[1,1],[2,1],[3,1]],
    [[2,0],[2,1],[2,2],[2,3]],
    [[0,2],[1,2],[2,2],[3,2]],
    [[1,0],[1,1],[1,2],[1,3]]
  ],
  2: [
    [[1,0],[2,0],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[2,1]]
  ],
  3: [
    [[1,0],[0,1],[1,1],[2,1]],
    [[1,0],[1,1],[2,1],[1,2]],
    [[0,1],[1,1],[2,1],[1,2]],
    [[1,0],[0,1],[1,1],[1,2]]
  ],
  4: [
    [[1,0],[2,0],[0,1],[1,1]],
    [[1,0],[1,1],[2,1],[2,2]],
    [[1,1],[2,1],[0,2],[1,2]],
    [[0,0],[0,1],[1,1],[1,2]]
  ],
  5: [
    [[0,0],[1,0],[1,1],[2,1]],
    [[2,0],[1,1],[2,1],[1,2]],
    [[0,1],[1,1],[1,2],[2,2]],
    [[1,0],[0,1],[1,1],[0,2]]
  ],
  6: [
    [[0,0],[0,1],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[1,2]],
    [[0,1],[1,1],[2,1],[2,2]],
    [[1,0],[1,1],[0,2],[1,2]]
  ],
  7: [
    [[2,0],[0,1],[1,1],[2,1]],
    [[1,0],[1,1],[1,2],[2,2]],
    [[0,1],[1,1],[2,1],[0,2]],
    [[0,0],[1,0],[1,1],[1,2]]
  ]
};

const PUYO_CHAIN_POWER = [0, 0, 8, 16, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352];
const PUYO_GROUP_BONUS = [0, 0, 0, 0, 0, 2, 3, 4, 5, 6, 7, 10];
const PUYO_COLOR_BONUS = [0, 0, 3, 6, 12, 24];
const TET_REN_TABLE = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5];

export function createInitialPuyotetState() {
  return {
    phase: "select",
    matchId: Date.now(),
    winner: null,
    winReason: "",
    p1: {
      mode: "puyo",
      ready: false,
      alive: true,
      score: 0,
      sentTotal: 0,
      pending: 0,
      lastAction: "",
      board: ""
    },
    p2: {
      mode: "tetris",
      ready: false,
      alive: true,
      score: 0,
      sentTotal: 0,
      pending: 0,
      lastAction: "",
      board: ""
    }
  };
}

function normalizePlayerNode(node, defaultMode) {
  return {
    mode: node?.mode === "tetris" ? "tetris" : node?.mode === "puyo" ? "puyo" : defaultMode,
    ready: Boolean(node?.ready),
    alive: node?.alive !== false,
    score: Number(node?.score ?? 0),
    sentTotal: Number(node?.sentTotal ?? 0),
    pending: Number(node?.pending ?? 0),
    lastAction: typeof node?.lastAction === "string" ? node.lastAction : "",
    board: typeof node?.board === "string" ? node.board : ""
  };
}

function normalizeState(raw) {
  return {
    phase: raw?.phase === "playing" || raw?.phase === "finished" ? raw.phase : "select",
    matchId: Number(raw?.matchId ?? 1),
    winner: raw?.winner ?? null,
    winReason: typeof raw?.winReason === "string" ? raw.winReason : "",
    p1: normalizePlayerNode(raw?.p1, "puyo"),
    p2: normalizePlayerNode(raw?.p2, "tetris")
  };
}

function convertAttackUnits(units, fromMode, toMode) {
  if (units <= 0) return 0;
  if (fromMode === toMode) return units;
  if (fromMode === "puyo" && toMode === "tetris") {
    return Math.max(1, Math.round(units / 4.2));
  }
  return Math.max(2, Math.round(units * 4.5));
}

/* ==================== ぷよぷよ エンジン ==================== */
class PuyoEngine {
  constructor({ onAttack, onAction, onDie }) {
    this.onAttack = onAttack;
    this.onAction = onAction;
    this.onDie = onDie;
    this.grid = Array.from({ length: PUYO_H }, () => Array(PUYO_W).fill(0));
    this.queue = [this.randomPair(), this.randomPair(), this.randomPair()];
    this.active = null;
    this.phase = "falling";
    this.fallAcc = 0;
    this.resolveTimer = 0;
    this.chainCount = 0;
    this.score = 0;
    this.pendingGarbage = 0;
    this.garbageBufferScore = 0;
    this.allClearBonus = false;
    this.flashingCells = [];
    this.quickTurnStamp = 0;
    this.lastRotDir = 0;
    this.spawnNext();
  }

  randomPair() {
    return [1 + Math.floor(Math.random() * 4), 1 + Math.floor(Math.random() * 4)];
  }

  getSubPos(x, y, rot) {
    if (rot === 0) return [x, y - 1];
    if (rot === 1) return [x + 1, y];
    if (rot === 2) return [x, y + 1];
    return [x - 1, y];
  }

  isEmpty(x, y) {
    if (x < 0 || x >= PUYO_W || y >= PUYO_H) return false;
    if (y < 0) return true;
    return this.grid[y][x] === 0;
  }

  canPlace(x, y, rot) {
    const [sx, sy] = this.getSubPos(x, y, rot);
    return this.isEmpty(x, y) && this.isEmpty(sx, sy);
  }

  spawnNext() {
    if (this.grid[1][2] !== 0) {
      this.phase = "dead";
      this.active = null;
      this.onDie("×マークまで積み上がりました！");
      return;
    }
    const [main, sub] = this.queue.shift();
    this.queue.push(this.randomPair());
    this.active = { x: 2, y: 1, rot: 0, main, sub };
    this.phase = "falling";
    this.fallAcc = 0;
  }

  addIncoming(amount) {
    this.pendingGarbage += amount;
  }

  move(dx) {
    if (this.phase !== "falling" || !this.active) return false;
    if (this.canPlace(this.active.x + dx, this.active.y, this.active.rot)) {
      this.active.x += dx;
      return true;
    }
    return false;
  }

  rotate(dir) {
    if (this.phase !== "falling" || !this.active) return false;
    const nextRot = (this.active.rot + dir + 4) % 4;
    const kicks = [[0, 0], [-1, 0], [1, 0], [0, -1]];
    for (const [kx, ky] of kicks) {
      if (this.canPlace(this.active.x + kx, this.active.y + ky, nextRot)) {
        this.active.x += kx;
        this.active.y += ky;
        this.active.rot = nextRot;
        return true;
      }
    }
    const now = performance.now();
    if (this.lastRotDir === dir && now - this.quickTurnStamp < 320) {
      const flipped = (this.active.rot + 2) % 4;
      if (this.canPlace(this.active.x, this.active.y, flipped)) {
        this.active.rot = flipped;
        this.quickTurnStamp = 0;
        return true;
      }
      if (this.canPlace(this.active.x, this.active.y - 1, flipped)) {
        this.active.y -= 1;
        this.active.rot = flipped;
        this.quickTurnStamp = 0;
        return true;
      }
    }
    this.lastRotDir = dir;
    this.quickTurnStamp = now;
    return false;
  }

  softDrop() {
    if (this.phase !== "falling" || !this.active) return false;
    if (this.canPlace(this.active.x, this.active.y + 1, this.active.rot)) {
      this.active.y += 1;
      this.score += 1;
      this.fallAcc = 0;
      return true;
    }
    this.lockActive();
    return false;
  }

  hardDrop() {
    if (this.phase !== "falling" || !this.active) return false;
    let moved = 0;
    while (this.canPlace(this.active.x, this.active.y + 1, this.active.rot)) {
      this.active.y += 1;
      moved += 1;
    }
    this.score += moved * 2;
    this.lockActive();
    return true;
  }

  lockActive() {
    if (!this.active) return;
    const { x, y, rot, main, sub } = this.active;
    const [sx, sy] = this.getSubPos(x, y, rot);
    if (y >= 0 && y < PUYO_H) this.grid[y][x] = main;
    if (sy >= 0 && sy < PUYO_H) this.grid[sy][sx] = sub;
    this.active = null;
    this.applyGravity();
    this.chainCount = 0;
    this.flashingCells = [];
    this.phase = "resolving";
    this.resolveTimer = 110;
  }

  applyGravity() {
    for (let x = 0; x < PUYO_W; x++) {
      let writeY = PUYO_H - 1;
      for (let y = PUYO_H - 1; y >= 0; y--) {
        if (this.grid[y][x] !== 0) {
          const val = this.grid[y][x];
          this.grid[y][x] = 0;
          this.grid[writeY][x] = val;
          writeY -= 1;
        }
      }
    }
  }

  findMatches() {
    const visited = Array.from({ length: PUYO_H }, () => Array(PUYO_W).fill(false));
    const groups = [];
    const dirs = [[1,0],[-1,0],[0,1],[0,-1]];

    for (let y = 1; y < PUYO_H; y++) {
      for (let x = 0; x < PUYO_W; x++) {
        const c = this.grid[y][x];
        if (c < 1 || c > 4 || visited[y][x]) continue;
        const queue = [[x, y]];
        const cells = [];
        visited[y][x] = true;
        while (queue.length) {
          const [cx, cy] = queue.shift();
          cells.push([cx, cy]);
          for (const [dx, dy] of dirs) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx >= 0 && nx < PUYO_W && ny >= 1 && ny < PUYO_H && !visited[ny][nx] && this.grid[ny][nx] === c) {
              visited[ny][nx] = true;
              queue.push([nx, ny]);
            }
          }
        }
        if (cells.length >= 4) groups.push({ color: c, cells });
      }
    }
    return groups;
  }

  stepResolve() {
    if (this.flashingCells.length > 0) {
      for (const [x, y] of this.flashingCells) this.grid[y][x] = 0;
      this.flashingCells = [];
      this.applyGravity();
      this.resolveTimer = 170;
      return;
    }

    const groups = this.findMatches();
    if (groups.length > 0) {
      this.chainCount += 1;
      const colorSet = new Set();
      let totalCleared = 0;
      let groupBonusSum = 0;
      const toRemove = new Set();

      for (const g of groups) {
        colorSet.add(g.color);
        totalCleared += g.cells.length;
        groupBonusSum += PUYO_GROUP_BONUS[Math.min(g.cells.length, PUYO_GROUP_BONUS.length - 1)];
        for (const [x, y] of g.cells) toRemove.add(`${x},${y}`);
      }

      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      for (const g of groups) {
        for (const [x, y] of g.cells) {
          for (const [dx, dy] of dirs) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < PUYO_W && ny >= 1 && ny < PUYO_H && this.grid[ny][nx] === 9) {
              toRemove.add(`${nx},${ny}`);
            }
          }
        }
      }

      this.flashingCells = Array.from(toRemove).map((s) => s.split(",").map(Number));

      const chainPower = PUYO_CHAIN_POWER[Math.min(this.chainCount, PUYO_CHAIN_POWER.length - 1)];
      const colorBonus = PUYO_COLOR_BONUS[Math.min(colorSet.size, PUYO_COLOR_BONUS.length - 1)];
      const mult = Math.max(1, chainPower + groupBonusSum + colorBonus);
      const stepScore = totalCleared * 10 * mult;
      this.score += stepScore;

      const totalPts = stepScore + this.garbageBufferScore;
      let generated = Math.floor(totalPts / 70);
      this.garbageBufferScore = totalPts % 70;
      if (this.allClearBonus) {
        generated += 30;
        this.allClearBonus = false;
      }
      if (generated === 0 && this.pendingGarbage > 0) generated = 1;

      if (generated > 0) {
        if (this.pendingGarbage > 0) {
          const offset = Math.min(this.pendingGarbage, generated);
          this.pendingGarbage -= offset;
          generated -= offset;
        }
        if (generated > 0) {
          this.onAttack(generated, `${this.chainCount}連鎖！`, this.chainCount);
        } else {
          this.onAction(`${this.chainCount}連鎖（相殺！）`, this.chainCount);
        }
      } else {
        this.onAction(`${this.chainCount}連鎖！`, this.chainCount);
      }

      this.resolveTimer = 250;
      return;
    }

    if (this.chainCount > 0) {
      let empty = true;
      for (let y = 1; y < PUYO_H; y++) {
        for (let x = 0; x < PUYO_W; x++) {
          if (this.grid[y][x] !== 0) {
            empty = false;
            break;
          }
        }
        if (!empty) break;
      }
      if (empty) {
        this.allClearBonus = true;
        this.onAction("全消し！（次回+30）", 5);
      }
    }

    if (this.pendingGarbage > 0 && this.chainCount === 0) {
      this.dropGarbage();
    }

    this.garbageBufferScore = 0;
    this.spawnNext();
  }

  dropGarbage() {
    const toDrop = Math.min(30, this.pendingGarbage);
    this.pendingGarbage -= toDrop;
    const fullRows = Math.floor(toDrop / PUYO_W);
    const rem = toDrop % PUYO_W;

    for (let r = 0; r < fullRows; r++) {
      for (let x = 0; x < PUYO_W; x++) this.dropSingleCell(x, 9);
    }
    if (rem > 0) {
      const cols = [0, 1, 2, 3, 4, 5];
      for (let i = cols.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cols[i], cols[j]] = [cols[j], cols[i]];
      }
      for (let i = 0; i < rem; i++) this.dropSingleCell(cols[i], 9);
    }
    this.onAction(`おじゃま ${toDrop}個 落下！`, 0);
  }

  dropSingleCell(x, val) {
    for (let y = PUYO_H - 1; y >= 0; y--) {
      if (this.grid[y][x] === 0) {
        this.grid[y][x] = val;
        return;
      }
    }
  }

  tick(dt) {
    if (this.phase === "dead") return;
    if (this.phase === "resolving") {
      this.resolveTimer -= dt;
      if (this.resolveTimer <= 0) this.stepResolve();
      return;
    }
    if (this.phase === "falling" && this.active) {
      this.fallAcc += dt;
      if (this.fallAcc >= 650) {
        this.fallAcc -= 650;
        if (this.canPlace(this.active.x, this.active.y + 1, this.active.rot)) {
          this.active.y += 1;
        } else {
          this.lockActive();
        }
      }
    }
  }

  serializeBoard() {
    let out = "";
    for (let y = 1; y < PUYO_H; y++) {
      for (let x = 0; x < PUYO_W; x++) {
        let v = this.grid[y][x];
        if (this.active) {
          const [sx, sy] = this.getSubPos(this.active.x, this.active.y, this.active.rot);
          if (x === this.active.x && y === this.active.y) v = this.active.main;
          else if (x === sx && y === sy) v = this.active.sub;
        }
        out += String(v);
      }
    }
    return out;
  }
}

/* ==================== テトリス エンジン ==================== */
class TetrisEngine {
  constructor({ onAttack, onAction, onDie }) {
    this.onAttack = onAttack;
    this.onAction = onAction;
    this.onDie = onDie;
    this.grid = Array.from({ length: TET_H }, () => Array(TET_W).fill(0));
    this.bag = [];
    this.queue = [];
    for (let i = 0; i < 4; i++) this.queue.push(this.drawFromBag());
    this.holdType = 0;
    this.holdUsed = false;
    this.active = null;
    this.phase = "falling";
    this.fallAcc = 0;
    this.lockAcc = 0;
    this.lockResets = 0;
    this.lastMoveWasRotate = false;
    this.b2b = false;
    this.ren = -1;
    this.score = 0;
    this.pendingGarbage = 0;
    this.spawnNext();
  }

  drawFromBag() {
    if (this.bag.length === 0) {
      this.bag = [1, 2, 3, 4, 5, 6, 7];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop();
  }

  getCells(type, x, y, rot) {
    return TET_SHAPES[type][rot].map(([ox, oy]) => [x + ox, y + oy]);
  }

  canPlace(type, x, y, rot) {
    for (const [cx, cy] of this.getCells(type, x, y, rot)) {
      if (cx < 0 || cx >= TET_W || cy >= TET_H) return false;
      if (cy >= 0 && this.grid[cy][cx] !== 0) return false;
    }
    return true;
  }

  spawnPiece(type) {
    const startX = 3;
    if (!this.canPlace(type, startX, 0, 0) && !this.canPlace(type, startX, 1, 0)) {
      this.phase = "dead";
      this.active = null;
      this.onDie("最上部まで積み上がりました！");
      return;
    }
    this.active = { type, x: startX, y: this.canPlace(type, startX, 1, 0) ? 1 : 0, rot: 0 };
    this.fallAcc = 0;
    this.lockAcc = 0;
    this.lockResets = 0;
    this.lastMoveWasRotate = false;
  }

  spawnNext() {
    const nextType = this.queue.shift();
    this.queue.push(this.drawFromBag());
    this.holdUsed = false;
    this.spawnPiece(nextType);
  }

  addIncoming(lines) {
    this.pendingGarbage += lines;
  }

  hold() {
    if (this.phase !== "falling" || !this.active || this.holdUsed) return false;
    const curr = this.active.type;
    this.holdUsed = true;
    if (this.holdType === 0) {
      this.holdType = curr;
      const nextType = this.queue.shift();
      this.queue.push(this.drawFromBag());
      this.spawnPiece(nextType);
    } else {
      const swap = this.holdType;
      this.holdType = curr;
      this.spawnPiece(swap);
    }
    return true;
  }

  move(dx) {
    if (this.phase !== "falling" || !this.active) return false;
    if (this.canPlace(this.active.type, this.active.x + dx, this.active.y, this.active.rot)) {
      this.active.x += dx;
      this.lastMoveWasRotate = false;
      this.resetLockIfGrounded();
      return true;
    }
    return false;
  }

  rotate(dir) {
    if (this.phase !== "falling" || !this.active) return false;
    const nextRot = (this.active.rot + dir + 4) % 4;
    const kicks = [[0,0],[-1,0],[1,0],[0,-1],[-1,-1],[1,-1],[-2,0],[2,0],[0,1]];
    for (const [kx, ky] of kicks) {
      if (this.canPlace(this.active.type, this.active.x + kx, this.active.y + ky, nextRot)) {
        this.active.x += kx;
        this.active.y += ky;
        this.active.rot = nextRot;
        this.lastMoveWasRotate = true;
        this.resetLockIfGrounded();
        return true;
      }
    }
    return false;
  }

  resetLockIfGrounded() {
    if (!this.active) return;
    const grounded = !this.canPlace(this.active.type, this.active.x, this.active.y + 1, this.active.rot);
    if (grounded && this.lockResets < 10) {
      this.lockAcc = 0;
      this.lockResets += 1;
    }
  }

  softDrop() {
    if (this.phase !== "falling" || !this.active) return false;
    if (this.canPlace(this.active.type, this.active.x, this.active.y + 1, this.active.rot)) {
      this.active.y += 1;
      this.score += 1;
      this.fallAcc = 0;
      this.lastMoveWasRotate = false;
      return true;
    }
    return false;
  }

  hardDrop() {
    if (this.phase !== "falling" || !this.active) return false;
    let moved = 0;
    while (this.canPlace(this.active.type, this.active.x, this.active.y + 1, this.active.rot)) {
      this.active.y += 1;
      moved += 1;
    }
    if (moved > 0) this.lastMoveWasRotate = false;
    this.score += moved * 2;
    this.lockActive();
    return true;
  }

  getGhostY() {
    if (!this.active) return 0;
    let gy = this.active.y;
    while (this.canPlace(this.active.type, this.active.x, gy + 1, this.active.rot)) gy += 1;
    return gy;
  }

  checkTSpin() {
    if (!this.active || this.active.type !== 3 || !this.lastMoveWasRotate) return false;
    const cx = this.active.x + 1;
    const cy = this.active.y + 1;
    const corners = [[cx-1,cy-1],[cx+1,cy-1],[cx-1,cy+1],[cx+1,cy+1]];
    let filled = 0;
    for (const [x, y] of corners) {
      if (x < 0 || x >= TET_W || y >= TET_H || (y >= 0 && this.grid[y][x] !== 0)) filled += 1;
    }
    return filled >= 3;
  }

  lockActive() {
    if (!this.active) return;
    const isTSpin = this.checkTSpin();
    const cells = this.getCells(this.active.type, this.active.x, this.active.y, this.active.rot);
    let allAboveVisible = true;
    for (const [cx, cy] of cells) {
      if (cy >= 0 && cy < TET_H) this.grid[cy][cx] = this.active.type;
      if (cy >= 2) allAboveVisible = false;
    }
    this.active = null;

    if (allAboveVisible) {
      this.phase = "dead";
      this.onDie("画面外に積み上がりました！");
      return;
    }

    let cleared = 0;
    for (let y = TET_H - 1; y >= 0; y--) {
      if (this.grid[y].every((v) => v !== 0)) {
        this.grid.splice(y, 1);
        this.grid.unshift(Array(TET_W).fill(0));
        cleared += 1;
        y += 1;
      }
    }

    if (cleared > 0) {
      this.ren += 1;
      let attack = 0;
      let label = "";
      let isDifficult = false;

      if (isTSpin) {
        isDifficult = true;
        if (cleared === 1) { attack = 2; label = "T-SPIN SINGLE!"; }
        else if (cleared === 2) { attack = 4; label = "T-SPIN DOUBLE!"; }
        else { attack = 6; label = "T-SPIN TRIPLE!"; }
      } else {
        if (cleared === 1) { attack = 0; label = "SINGLE"; }
        else if (cleared === 2) { attack = 1; label = "DOUBLE"; }
        else if (cleared === 3) { attack = 2; label = "TRIPLE"; }
        else { attack = 4; label = "TETRIS!"; isDifficult = true; }
      }

      if (isDifficult && this.b2b) {
        attack += 1;
        label = `B2B ${label}`;
      }
      this.b2b = isDifficult;

      const renBonus = TET_REN_TABLE[Math.min(this.ren, TET_REN_TABLE.length - 1)];
      attack += renBonus;
      if (this.ren >= 1) label = label ? `${label} (${this.ren}REN)` : `${this.ren}REN`;

      const perfectClear = this.grid.every((row) => row.every((v) => v === 0));
      if (perfectClear) {
        attack += 10;
        label = "PERFECT CLEAR!!";
      }

      this.score += cleared * 150 * (this.ren + 1) + (isTSpin ? 400 : 0) + (perfectClear ? 1500 : 0);

      if (attack > 0) {
        if (this.pendingGarbage > 0) {
          const offset = Math.min(this.pendingGarbage, attack);
          this.pendingGarbage -= offset;
          attack -= offset;
        }
        if (attack > 0) {
          this.onAttack(attack, label, Math.min(6, Math.max(1, attack)));
        } else {
          this.onAction(`${label}（相殺！）`, 2);
        }
      } else if (label) {
        this.onAction(label, 1);
      }
    } else {
      this.ren = -1;
      if (this.pendingGarbage > 0) this.riseGarbage();
    }

    if (this.phase !== "dead") this.spawnNext();
  }

  riseGarbage() {
    const lines = Math.min(7, this.pendingGarbage);
    this.pendingGarbage -= lines;
    const hole = Math.floor(Math.random() * TET_W);
    for (let i = 0; i < lines; i++) {
      const topOccupied = this.grid[0].some((v) => v !== 0);
      this.grid.shift();
      const row = Array(TET_W).fill(8);
      row[hole] = 0;
      this.grid.push(row);
      if (topOccupied) {
        this.phase = "dead";
        this.onDie("おじゃまラインで押し上げられました！");
        return;
      }
    }
    this.onAction(`おじゃま ${lines}段 せり上がり！`, 0);
  }

  tick(dt) {
    if (this.phase !== "falling" || !this.active) return;
    const grounded = !this.canPlace(this.active.type, this.active.x, this.active.y + 1, this.active.rot);
    if (grounded) {
      this.lockAcc += dt;
      if (this.lockAcc >= 480) this.lockActive();
    } else {
      this.lockAcc = 0;
      this.fallAcc += dt;
      if (this.fallAcc >= 680) {
        this.fallAcc -= 680;
        this.active.y += 1;
        this.lastMoveWasRotate = false;
      }
    }
  }

  serializeBoard() {
    const temp = this.grid.map((r) => r.slice());
    if (this.active) {
      for (const [cx, cy] of this.getCells(this.active.type, this.active.x, this.active.y, this.active.rot)) {
        if (cy >= 0 && cy < TET_H && cx >= 0 && cx < TET_W) temp[cy][cx] = this.active.type;
      }
    }
    let out = "";
    for (let y = 2; y < TET_H; y++) {
      for (let x = 0; x < TET_W; x++) out += String(temp[y][x]);
    }
    return out;
  }
}

/* ==================== Canvas 描画 ==================== */
function drawPuyoCell(ctx, x, y, size, colorId, flashing = false) {
  const spec = PUYO_COLORS[colorId];
  if (!spec) return;
  const cx = x + size / 2;
  const cy = y + size / 2;
  const r = size * 0.43;

  ctx.save();
  if (flashing) ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = spec.fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.strokeStyle = "#18181b";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = spec.hi;
  ctx.fill();

  if (colorId !== 9 && size >= 14) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx - r * 0.28, cy + r * 0.04, r * 0.22, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.28, cy + r * 0.04, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spec.eye;
    ctx.beginPath();
    ctx.arc(cx - r * 0.24, cy + r * 0.06, r * 0.11, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.24, cy + r * 0.06, r * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawTetCell(ctx, x, y, size, typeId, ghost = false) {
  const color = TET_COLORS[typeId];
  if (!color) return;
  ctx.save();
  if (ghost) {
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
    ctx.restore();
    return;
  }
  ctx.fillStyle = color;
  ctx.fillRect(x + 0.5, y + 0.5, size - 1, size - 1);
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(x + 1, y + 1, size - 2, Math.max(2, size * 0.18));
  ctx.strokeStyle = "#18181b";
  ctx.lineWidth = Math.max(1, size * 0.08);
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
  ctx.restore();
}

function drawMainBoard(canvas, engine, mode) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#18181b";
  ctx.fillRect(0, 0, w, h);

  if (mode === "puyo") {
    const cell = Math.floor(Math.min(w / PUYO_W, h / 12));
    const ox = Math.floor((w - cell * PUYO_W) / 2);
    const oy = Math.floor((h - cell * 12) / 2);

    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= PUYO_W; x++) {
      ctx.beginPath();
      ctx.moveTo(ox + x * cell, oy);
      ctx.lineTo(ox + x * cell, oy + 12 * cell);
      ctx.stroke();
    }
    for (let y = 0; y <= 12; y++) {
      ctx.beginPath();
      ctx.moveTo(ox, oy + y * cell);
      ctx.lineTo(ox + PUYO_W * cell, oy + y * cell);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
    ctx.lineWidth = 3;
    const xx = ox + 2 * cell;
    ctx.beginPath();
    ctx.moveTo(xx + cell * 0.22, oy + cell * 0.22);
    ctx.lineTo(xx + cell * 0.78, oy + cell * 0.78);
    ctx.moveTo(xx + cell * 0.78, oy + cell * 0.22);
    ctx.lineTo(xx + cell * 0.22, oy + cell * 0.78);
    ctx.stroke();

    const flashSet = new Set((engine.flashingCells || []).map(([fx, fy]) => `${fx},${fy}`));
    for (let y = 1; y < PUYO_H; y++) {
      for (let x = 0; x < PUYO_W; x++) {
        const c = engine.grid[y][x];
        if (c !== 0) drawPuyoCell(ctx, ox + x * cell, oy + (y - 1) * cell, cell, c, flashSet.has(`${x},${y}`));
      }
    }

    if (engine.active) {
      const { x, y, rot, main, sub } = engine.active;
      const [sx, sy] = engine.getSubPos(x, y, rot);
      if (y >= 1) drawPuyoCell(ctx, ox + x * cell, oy + (y - 1) * cell, cell, main);
      if (sy >= 1) drawPuyoCell(ctx, ox + sx * cell, oy + (sy - 1) * cell, cell, sub);
    }
  } else {
    const cell = Math.floor(Math.min(w / TET_W, h / 20));
    const ox = Math.floor((w - cell * TET_W) / 2);
    const oy = Math.floor((h - cell * 20) / 2);

    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= TET_W; x++) {
      ctx.beginPath();
      ctx.moveTo(ox + x * cell, oy);
      ctx.lineTo(ox + x * cell, oy + 20 * cell);
      ctx.stroke();
    }
    for (let y = 0; y <= 20; y++) {
      ctx.beginPath();
      ctx.moveTo(ox, oy + y * cell);
      ctx.lineTo(ox + TET_W * cell, oy + y * cell);
      ctx.stroke();
    }

    for (let y = 2; y < TET_H; y++) {
      for (let x = 0; x < TET_W; x++) {
        const v = engine.grid[y][x];
        if (v !== 0) drawTetCell(ctx, ox + x * cell, oy + (y - 2) * cell, cell, v, false);
      }
    }

    if (engine.active) {
      const gy = engine.getGhostY();
      for (const [cx, cy] of engine.getCells(engine.active.type, engine.active.x, gy, engine.active.rot)) {
        if (cy >= 2) drawTetCell(ctx, ox + cx * cell, oy + (cy - 2) * cell, cell, engine.active.type, true);
      }
      for (const [cx, cy] of engine.getCells(engine.active.type, engine.active.x, engine.active.y, engine.active.rot)) {
        if (cy >= 2) drawTetCell(ctx, ox + cx * cell, oy + (cy - 2) * cell, cell, engine.active.type, false);
      }
    }
  }
}

function drawMiniOpponentBoard(canvas, boardStr, mode) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#18181b";
  ctx.fillRect(0, 0, w, h);
  if (!boardStr) return;

  if (mode === "puyo") {
    const cell = Math.floor(Math.min(w / PUYO_W, h / 12));
    const ox = Math.floor((w - cell * PUYO_W) / 2);
    const oy = Math.floor((h - cell * 12) / 2);
    for (let i = 0; i < Math.min(boardStr.length, PUYO_W * 12); i++) {
      const v = Number(boardStr[i]);
      if (v > 0) drawPuyoCell(ctx, ox + (i % PUYO_W) * cell, oy + Math.floor(i / PUYO_W) * cell, cell, v, false);
    }
  } else {
    const cell = Math.floor(Math.min(w / TET_W, h / 20));
    const ox = Math.floor((w - cell * TET_W) / 2);
    const oy = Math.floor((h - cell * 20) / 2);
    for (let i = 0; i < Math.min(boardStr.length, TET_W * 20); i++) {
      const v = Number(boardStr[i]);
      if (v > 0) drawTetCell(ctx, ox + (i % TET_W) * cell, oy + Math.floor(i / TET_W) * cell, cell, v, false);
    }
  }
}

function drawPreviewBox(canvas, item, mode) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#27272a";
  ctx.fillRect(0, 0, w, h);
  if (!item) return;

  if (mode === "puyo" && Array.isArray(item)) {
    const [main, sub] = item;
    const cell = Math.floor(Math.min(w * 0.65, h / 2.2));
    const ox = Math.floor((w - cell) / 2);
    const oy = Math.floor((h - cell * 2) / 2);
    drawPuyoCell(ctx, ox, oy, cell, sub);
    drawPuyoCell(ctx, ox, oy + cell, cell, main);
  } else if (mode === "tetris" && typeof item === "number" && TET_SHAPES[item]) {
    const cells = TET_SHAPES[item][0];
    const minX = Math.min(...cells.map((c) => c[0]));
    const maxX = Math.max(...cells.map((c) => c[0]));
    const minY = Math.min(...cells.map((c) => c[1]));
    const maxY = Math.max(...cells.map((c) => c[1]));
    const cols = maxX - minX + 1;
    const rows = maxY - minY + 1;
    const cell = Math.floor(Math.min((w - 8) / cols, (h - 8) / rows, 18));
    const ox = Math.floor((w - cols * cell) / 2);
    const oy = Math.floor((h - rows * cell) / 2);
    for (const [cx, cy] of cells) {
      drawTetCell(ctx, ox + (cx - minX) * cell, oy + (cy - minY) * cell, cell, item, false);
    }
  }
}

/* ==================== マウントコントローラー ==================== */
export function mountPuyotetGame(container, initialCtx) {
  let ctx = initialCtx;
  let safeState = normalizeState(initialCtx.state);
  let soloMode = false;
  let currentMatchId = null;
  let engine = null;
  let cpuEngine = null;
  let cpuBrain = null;
  let myActiveMode = "puyo";
  let cpuActiveMode = "tetris";
  let mySentTotal = 0;
  let lastSeenOppSent = 0;
  let rafId = null;
  let lastFrameTime = 0;
  let lastSyncTime = 0;
  let actionFlashTimer = null;
  let holdRepeatInterval = null;
  let destroyed = false;

  container.textContent = "";

  const root = document.createElement("div");
  root.className = "pt-root";

  const selectView = document.createElement("div");
  selectView.className = "pt-select-view";
  selectView.innerHTML = `
    <div class="game-header-box">
      <h2 class="game-title-sm">ぷよテトVS</h2>
      <span class="turn-pill is-my-turn">スタイル選択</span>
    </div>
    <p class="panel-sub" id="pt-select-sub">各自「ぷよぷよ」か「テトリス」を選んで準備OKを押してください！</p>
    <div class="pt-mode-label">あなたのスタイル</div>
    <div class="pt-mode-grid">
      <button type="button" class="pt-mode-btn" data-target="my" data-mode="puyo">
        <span class="pt-mode-emoji">🟢</span>
        <span class="pt-mode-name">ぷよぷよ</span>
        <span class="pt-mode-info">6×12 / 4色連鎖＆相殺</span>
      </button>
      <button type="button" class="pt-mode-btn" data-target="my" data-mode="tetris">
        <span class="pt-mode-emoji">🟦</span>
        <span class="pt-mode-name">テトリス</span>
        <span class="pt-mode-info">10×20 / HOLD・T-Spin・REN</span>
      </button>
    </div>

    <div id="pt-cpu-style-wrap" hidden>
      <div class="pt-mode-label">CPUのスタイル</div>
      <div class="pt-mode-grid">
        <button type="button" class="pt-mode-btn pt-cpu-mode-btn" data-target="cpu" data-mode="puyo">
          <span class="pt-mode-emoji">🟢</span>
          <span class="pt-mode-name">CPU: ぷよ</span>
        </button>
        <button type="button" class="pt-mode-btn pt-cpu-mode-btn" data-target="cpu" data-mode="tetris">
          <span class="pt-mode-emoji">🟦</span>
          <span class="pt-mode-name">CPU: テトリス</span>
        </button>
      </div>
    </div>

    <div class="pt-ready-board" id="pt-ready-board">
      <div class="pt-ready-card" id="pt-ready-p1"></div>
      <div class="pt-ready-card" id="pt-ready-p2"></div>
    </div>
    <div class="pt-select-actions">
      <button type="button" id="pt-btn-ready" class="btn btn-primary btn-lg">準備OKにする</button>
      <button type="button" id="pt-btn-solo" class="btn btn-ghost btn-sm">1人で練習スタート</button>
    </div>
  `;

  const playView = document.createElement("div");
  playView.className = "pt-play-view";
  playView.hidden = true;
  playView.innerHTML = `
    <div class="pt-hud-bar">
      <div class="pt-hud-item">
        <span class="muted-label">SCORE</span>
        <strong id="pt-my-score" class="pt-hud-val">0</strong>
      </div>
      <div class="pt-hud-item pt-hud-garbage">
        <span class="muted-label">予告おじゃま</span>
        <strong id="pt-my-pending" class="pt-hud-val">0</strong>
      </div>
      <div class="pt-hud-item">
        <span class="muted-label" id="pt-opp-label">RIVAL</span>
        <strong id="pt-opp-score" class="pt-hud-val">0</strong>
      </div>
    </div>

    <div class="pt-arena">
      <div class="pt-main-wrap">
        <canvas id="pt-main-canvas" width="220" height="440" class="pt-main-canvas"></canvas>
        <div id="pt-callout" class="pt-callout" hidden></div>
      </div>

      <div class="pt-side-col">
        <div class="pt-side-box" id="pt-hold-box">
          <div class="pt-side-label">HOLD</div>
          <canvas id="pt-hold-canvas" width="68" height="54"></canvas>
        </div>
        <div class="pt-side-box">
          <div class="pt-side-label">NEXT</div>
          <canvas id="pt-next1-canvas" width="68" height="54"></canvas>
          <canvas id="pt-next2-canvas" width="68" height="46"></canvas>
        </div>
        <div class="pt-side-box pt-opp-box">
          <div class="pt-side-label" id="pt-opp-mode-tag">相手盤面</div>
          <canvas id="pt-opp-canvas" width="84" height="168" class="pt-opp-canvas"></canvas>
          <div id="pt-opp-action" class="pt-opp-action"></div>
        </div>
      </div>
    </div>

    <div class="pt-controls">
      <div class="pt-pad-group">
        <button type="button" class="pt-pad-btn" data-act="left">◀</button>
        <button type="button" class="pt-pad-btn" data-act="down">▼</button>
        <button type="button" class="pt-pad-btn" data-act="right">▶</button>
      </div>
      <div class="pt-pad-group">
        <button type="button" class="pt-pad-btn pt-pad-rot" data-act="rotL">↺</button>
        <button type="button" class="pt-pad-btn pt-pad-rot" data-act="rotR">↻</button>
        <button type="button" class="pt-pad-btn pt-pad-drop" data-act="hard">⬇</button>
        <button type="button" class="pt-pad-btn pt-pad-hold" id="pt-pad-hold" data-act="hold">H</button>
      </div>
    </div>
    <p class="pt-key-hint">PC操作: ←→移動 / ↓ソフト / ↑orSpace即落下 / Z・X回転 / Cホールド</p>

    <div id="pt-result-banner" class="result-banner" hidden>
      <div id="pt-result-text"></div>
      <button type="button" id="pt-btn-rematch" class="btn btn-primary btn-sm">スタイル選択へ戻る</button>
    </div>
  `;

  root.append(selectView, playView);
  container.append(root);

  const dom = {
    selectSub: selectView.querySelector("#pt-select-sub"),
    myModeBtns: selectView.querySelectorAll('.pt-mode-btn[data-target="my"]'),
    cpuStyleWrap: selectView.querySelector("#pt-cpu-style-wrap"),
    cpuModeBtns: selectView.querySelectorAll('.pt-mode-btn[data-target="cpu"]'),
    readyBoard: selectView.querySelector("#pt-ready-board"),
    readyP1: selectView.querySelector("#pt-ready-p1"),
    readyP2: selectView.querySelector("#pt-ready-p2"),
    btnReady: selectView.querySelector("#pt-btn-ready"),
    btnSolo: selectView.querySelector("#pt-btn-solo"),
    myScore: playView.querySelector("#pt-my-score"),
    myPending: playView.querySelector("#pt-my-pending"),
    oppLabel: playView.querySelector("#pt-opp-label"),
    oppScore: playView.querySelector("#pt-opp-score"),
    mainCanvas: playView.querySelector("#pt-main-canvas"),
    callout: playView.querySelector("#pt-callout"),
    holdBox: playView.querySelector("#pt-hold-box"),
    holdCanvas: playView.querySelector("#pt-hold-canvas"),
    next1Canvas: playView.querySelector("#pt-next1-canvas"),
    next2Canvas: playView.querySelector("#pt-next2-canvas"),
    oppCanvas: playView.querySelector("#pt-opp-canvas"),
    oppModeTag: playView.querySelector("#pt-opp-mode-tag"),
    oppAction: playView.querySelector("#pt-opp-action"),
    padHold: playView.querySelector("#pt-pad-hold"),
    padBtns: playView.querySelectorAll(".pt-pad-btn"),
    resultBanner: playView.querySelector("#pt-result-banner"),
    resultText: playView.querySelector("#pt-result-text"),
    btnRematch: playView.querySelector("#pt-btn-rematch")
  };

  function getRoles() {
    const myRole = ctx.myRole === "p2" ? "p2" : "p1";
    const oppRole = myRole === "p1" ? "p2" : "p1";
    return { myRole, oppRole };
  }

  function showCallout(text) {
    if (!text) return;
    dom.callout.textContent = text;
    dom.callout.hidden = false;
    dom.callout.classList.remove("is-pop");
    void dom.callout.offsetWidth;
    dom.callout.classList.add("is-pop");
    clearTimeout(actionFlashTimer);
    actionFlashTimer = setTimeout(() => {
      dom.callout.hidden = true;
    }, 1100);
  }

  function playChainSound(level) {
    if (!ctx.sfx) return;
    if (level >= 1) ctx.sfx.chain?.(level) || ctx.sfx.confirm?.();
    else ctx.sfx.tap?.();
  }

  function syncMyNode(force = false, actionText = null) {
    if (soloMode || ctx.isCpuMode || !engine) return;
    const now = performance.now();
    if (!force && now - lastSyncTime < 220) return;
    lastSyncTime = now;

    const { myRole } = getRoles();
    const payload = {
      mode: myActiveMode,
      ready: true,
      alive: engine.phase !== "dead",
      score: engine.score,
      sentTotal: mySentTotal,
      pending: engine.pendingGarbage,
      board: engine.serializeBoard()
    };
    if (actionText !== null) payload.lastAction = actionText;
    ctx.onCommitSub(myRole, payload);
  }

  function finishCpuMatch(winnerRole, reasonText) {
    stopLoop();
    const next = structuredClone(safeState);
    next.phase = "finished";
    next.winner = winnerRole;
    next.winReason = reasonText;
    safeState = next;
    dom.resultText.textContent = reasonText;
    dom.resultBanner.hidden = false;
    ctx.onCommit(next);
  }

  function startEngine(mode, matchId, oppModeForCpu = "tetris") {
    stopLoop();
    currentMatchId = matchId;
    myActiveMode = mode;
    cpuActiveMode = oppModeForCpu;
    mySentTotal = 0;
    lastSeenOppSent = 0;
    lastSyncTime = 0;
    cpuEngine = null;
    cpuBrain = null;

    const myCallbacks = {
      onAttack: (units, label, level) => {
        mySentTotal += units;
        showCallout(`${label} (+${units})`);
        playChainSound(level);
        if (ctx.isCpuMode && cpuEngine) {
          const incoming = convertAttackUnits(units, myActiveMode, cpuActiveMode);
          if (incoming > 0) cpuEngine.addIncoming(incoming);
        } else {
          syncMyNode(true, `${label}`);
        }
      },
      onAction: (label, level) => {
        showCallout(label);
        playChainSound(level);
        syncMyNode(true, label);
      },
      onDie: (reason) => {
        showCallout("GAME OVER!");
        ctx.sfx?.lose?.();
        if (soloMode) {
          dom.resultText.textContent = `練習終了！（${reason} / SCORE: ${engine.score}）`;
          dom.resultBanner.hidden = false;
        } else if (ctx.isCpuMode) {
          const cpuName = ctx.players?.p2?.name || "CPU";
          finishCpuMatch("p2", `${cpuName} の勝利！（あなたが${reason}）`);
        } else {
          const { myRole, oppRole } = getRoles();
          const oppName = ctx.players?.[oppRole]?.name || oppRole.toUpperCase();
          syncMyNode(true, "窒息...");
          ctx.onCommitSub("", {
            phase: "finished",
            winner: oppRole,
            winReason: `${ctx.players?.[myRole]?.name || myRole.toUpperCase()}が${reason} → ${oppName}の勝利！`
          });
        }
      }
    };

    engine = mode === "tetris" ? new TetrisEngine(myCallbacks) : new PuyoEngine(myCallbacks);

    if (ctx.isCpuMode && !soloMode) {
      const cpuCallbacks = {
        onAttack: (units, label) => {
          dom.oppAction.textContent = label;
          const incoming = convertAttackUnits(units, cpuActiveMode, myActiveMode);
          if (incoming > 0 && engine && engine.phase !== "dead") {
            engine.addIncoming(incoming);
            showCallout(`警告！CPUから +${incoming}`);
          }
        },
        onAction: (label) => {
          dom.oppAction.textContent = label;
        },
        onDie: (reason) => {
          const myName = ctx.players?.p1?.name || "あなた";
          const cpuName = ctx.players?.p2?.name || "CPU";
          finishCpuMatch("p1", `🏆 ${myName} の勝利！（${cpuName}が${reason}）`);
        }
      };
      cpuEngine = cpuActiveMode === "tetris" ? new TetrisEngine(cpuCallbacks) : new PuyoEngine(cpuCallbacks);
      cpuBrain = new PuyotetCpuController(cpuEngine, cpuActiveMode, ctx.cpuLevel || "normal");
      dom.oppAction.textContent = "BATTLE!";
    }

    dom.holdBox.hidden = mode !== "tetris";
    dom.padHold.hidden = mode !== "tetris";
    dom.resultBanner.hidden = true;
    dom.callout.hidden = true;

    if (mode === "puyo") {
      dom.mainCanvas.width = 216;
      dom.mainCanvas.height = 432;
    } else {
      dom.mainCanvas.width = 220;
      dom.mainCanvas.height = 440;
    }

    syncMyNode(true, "START!");
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    stopPadRepeat();
  }

  function loop(now) {
    if (destroyed) return;
    const dt = Math.min(80, now - lastFrameTime);
    lastFrameTime = now;

    const activePlay = soloMode || safeState.phase === "playing";
    if (engine && activePlay) {
      engine.tick(dt);
      drawMainBoard(dom.mainCanvas, engine, myActiveMode);
      dom.myScore.textContent = String(engine.score);
      dom.myPending.textContent =
        myActiveMode === "puyo" ? `${engine.pendingGarbage}個` : `${engine.pendingGarbage}段`;
      dom.myPending.classList.toggle("is-danger", engine.pendingGarbage > 0);

      if (myActiveMode === "puyo") {
        drawPreviewBox(dom.next1Canvas, engine.queue[0], "puyo");
        drawPreviewBox(dom.next2Canvas, engine.queue[1], "puyo");
      } else {
        drawPreviewBox(dom.holdCanvas, engine.holdType, "tetris");
        drawPreviewBox(dom.next1Canvas, engine.queue[0], "tetris");
        drawPreviewBox(dom.next2Canvas, engine.queue[1], "tetris");
      }

      if (ctx.isCpuMode && cpuEngine && cpuBrain && cpuEngine.phase !== "dead") {
        cpuBrain.tick(dt);
        cpuEngine.tick(dt);
        dom.oppScore.textContent = String(cpuEngine.score);
        drawMiniOpponentBoard(dom.oppCanvas, cpuEngine.serializeBoard(), cpuActiveMode);
      } else {
        syncMyNode(false);
      }
    }

    const bothAlive = engine && engine.phase !== "dead" && (!cpuEngine || cpuEngine.phase !== "dead");
    if (bothAlive && activePlay) {
      rafId = requestAnimationFrame(loop);
    } else {
      rafId = null;
    }
  }

  function performAction(act) {
    if (!engine || engine.phase === "dead") return;
    if (!soloMode && safeState.phase !== "playing") return;

    let changed = false;
    if (act === "left") changed = engine.move(-1);
    else if (act === "right") changed = engine.move(1);
    else if (act === "down") changed = engine.softDrop();
    else if (act === "rotL") changed = engine.rotate(-1);
    else if (act === "rotR") changed = engine.rotate(1);
    else if (act === "hard") changed = engine.hardDrop();
    else if (act === "hold" && myActiveMode === "tetris") changed = engine.hold();

    if (changed) {
      ctx.sfx?.tap?.();
      drawMainBoard(dom.mainCanvas, engine, myActiveMode);
    }
  }

  function stopPadRepeat() {
    if (holdRepeatInterval) {
      clearInterval(holdRepeatInterval);
      holdRepeatInterval = null;
    }
  }

  dom.myModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const { myRole } = getRoles();
      const chosen = btn.dataset.mode;
      ctx.sfx?.tap?.();
      if (ctx.isCpuMode) {
        const next = structuredClone(safeState);
        next[myRole].mode = chosen;
        ctx.onCommit(next);
      } else {
        ctx.onCommitSub(myRole, { mode: chosen, ready: false });
      }
    });
  });

  dom.cpuModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!ctx.isCpuMode) return;
      ctx.sfx?.tap?.();
      const next = structuredClone(safeState);
      next.p2.mode = btn.dataset.mode;
      ctx.onCommit(next);
    });
  });

  dom.btnReady.addEventListener("click", () => {
    const { myRole } = getRoles();
    ctx.sfx?.confirm?.();
    if (ctx.isCpuMode) {
      const next = structuredClone(safeState);
      next.phase = "playing";
      next.matchId = Date.now();
      next.winner = null;
      next.winReason = "";
      next.p1.ready = true;
      next.p2.ready = true;
      ctx.onCommit(next);
      return;
    }
    const currentReady = safeState[myRole].ready;
    ctx.onCommitSub(myRole, { ready: !currentReady });
  });

  dom.btnSolo.addEventListener("click", () => {
    const { myRole } = getRoles();
    soloMode = true;
    ctx.sfx?.confirm?.();
    selectView.hidden = true;
    playView.hidden = false;
    dom.oppLabel.textContent = "SOLO";
    dom.oppScore.textContent = "-";
    dom.oppModeTag.textContent = "練習モード";
    dom.oppAction.textContent = "";
    drawMiniOpponentBoard(dom.oppCanvas, "", "puyo");
    startEngine(safeState[myRole].mode, Date.now());
  });

  dom.btnRematch.addEventListener("click", () => {
    ctx.sfx?.confirm?.();
    stopLoop();
    engine = null;
    cpuEngine = null;
    cpuBrain = null;
    currentMatchId = null;
    if (soloMode) {
      soloMode = false;
      renderFromState();
    } else {
      const fresh = createInitialPuyotetState();
      fresh.p1.mode = safeState.p1.mode;
      fresh.p2.mode = safeState.p2.mode;
      ctx.onCommit(fresh);
    }
  });

  dom.padBtns.forEach((btn) => {
    const act = btn.dataset.act;
    const repeatable = act === "left" || act === "right" || act === "down";
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      performAction(act);
      if (repeatable) {
        stopPadRepeat();
        holdRepeatInterval = setInterval(() => performAction(act), act === "down" ? 65 : 105);
      }
    });
    btn.addEventListener("pointerup", stopPadRepeat);
    btn.addEventListener("pointerleave", stopPadRepeat);
    btn.addEventListener("pointercancel", stopPadRepeat);
  });

  const onKeyDown = (e) => {
    if (destroyed || playView.hidden) return;
    if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === "ArrowLeft") performAction("left");
    else if (e.code === "ArrowRight") performAction("right");
    else if (e.code === "ArrowDown") performAction("down");
    else if (e.code === "ArrowUp" || e.code === "Space") performAction("hard");
    else if (e.code === "KeyZ") performAction("rotL");
    else if (e.code === "KeyX") performAction("rotR");
    else if (e.code === "KeyC" || e.code === "ShiftLeft" || e.code === "ShiftRight") performAction("hold");
  };
  window.addEventListener("keydown", onKeyDown);

  function renderFromState() {
    if (soloMode) return;
    const { myRole, oppRole } = getRoles();
    const myNode = safeState[myRole];
    const oppNode = safeState[oppRole];

    if (safeState.phase === "select") {
      stopLoop();
      engine = null;
      cpuEngine = null;
      cpuBrain = null;
      currentMatchId = null;
      selectView.hidden = false;
      playView.hidden = true;

      dom.myModeBtns.forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.mode === myNode.mode);
      });

      if (ctx.isCpuMode) {
        dom.selectSub.textContent = "自分とCPUのスタイルを選んで対戦スタート！";
        dom.cpuStyleWrap.hidden = false;
        dom.readyBoard.hidden = true;
        dom.btnSolo.hidden = true;
        dom.cpuModeBtns.forEach((btn) => {
          btn.classList.toggle("is-active", btn.dataset.mode === safeState.p2.mode);
        });
        dom.btnReady.textContent = "⚡ CPUと対戦スタート！";
        dom.btnReady.classList.add("btn-primary");
        dom.btnReady.classList.remove("btn-yellow");
        return;
      }

      dom.selectSub.textContent = "各自「ぷよぷよ」か「テトリス」を選んで準備OKを押してください！";
      dom.cpuStyleWrap.hidden = true;
      dom.readyBoard.hidden = false;
      dom.btnSolo.hidden = false;

      const p1Name = ctx.players?.p1?.name || "P1";
      const p2Name = ctx.players?.p2?.name || "P2（待機中）";
      const modeLabel = (m) => (m === "tetris" ? "🟦 テトリス" : "🟢 ぷよぷよ");

      dom.readyP1.innerHTML = `
        <div class="muted-label">P1: ${p1Name}</div>
        <div class="pt-ready-mode">${modeLabel(safeState.p1.mode)}</div>
        <div class="pt-ready-status ${safeState.p1.ready ? "is-ok" : ""}">${safeState.p1.ready ? "✔ READY!" : "選択中..."}</div>
      `;
      dom.readyP2.innerHTML = `
        <div class="muted-label">P2: ${p2Name}</div>
        <div class="pt-ready-mode">${modeLabel(safeState.p2.mode)}</div>
        <div class="pt-ready-status ${safeState.p2.ready ? "is-ok" : ""}">${safeState.p2.ready ? "✔ READY!" : "選択中..."}</div>
      `;

      dom.btnReady.textContent = myNode.ready ? "準備キャンセル" : "準備OKにする";
      dom.btnReady.classList.toggle("btn-yellow", myNode.ready);
      dom.btnReady.classList.toggle("btn-primary", !myNode.ready);

      const bothJoined = Boolean(ctx.players?.p1?.name && ctx.players?.p2?.name);
      if (myRole === "p1" && bothJoined && safeState.p1.ready && safeState.p2.ready) {
        ctx.onCommitSub("", {
          phase: "playing",
          matchId: Date.now(),
          winner: null,
          winReason: "",
          p1: { ...safeState.p1, alive: true, score: 0, sentTotal: 0, pending: 0, lastAction: "", board: "" },
          p2: { ...safeState.p2, alive: true, score: 0, sentTotal: 0, pending: 0, lastAction: "", board: "" }
        });
      }
      return;
    }

    selectView.hidden = true;
    playView.hidden = false;

    const oppName = ctx.players?.[oppRole]?.name || oppRole.toUpperCase();
    dom.oppLabel.textContent = oppName;
    dom.oppModeTag.textContent = oppNode.mode === "tetris" ? "相手: テト" : "相手: ぷよ";

    if (!ctx.isCpuMode) {
      dom.oppScore.textContent = String(oppNode.score);
      dom.oppAction.textContent = oppNode.lastAction || "";
      drawMiniOpponentBoard(dom.oppCanvas, oppNode.board, oppNode.mode);
    }

    if (safeState.phase === "playing") {
      if (!engine || currentMatchId !== safeState.matchId) {
        startEngine(myNode.mode, safeState.matchId, oppNode.mode);
      }

      if (!ctx.isCpuMode && engine && oppNode.sentTotal > lastSeenOppSent) {
        const delta = oppNode.sentTotal - lastSeenOppSent;
        lastSeenOppSent = oppNode.sentTotal;
        const incoming = convertAttackUnits(delta, oppNode.mode, myActiveMode);
        if (incoming > 0) {
          engine.addIncoming(incoming);
          showCallout(`警告！おじゃま +${incoming}`);
        }
      }
    }

    if (safeState.phase === "finished") {
      stopLoop();
      dom.resultText.textContent =
        safeState.winReason ||
        `勝者: ${ctx.players?.[safeState.winner]?.name || (safeState.winner || "").toUpperCase()}`;
      dom.resultBanner.hidden = false;
    }
  }

  renderFromState();

  return {
    update(nextCtx) {
      if (destroyed) return;
      ctx = nextCtx;
      safeState = normalizeState(nextCtx.state);
      renderFromState();
    },
    destroy() {
      destroyed = true;
      stopLoop();
      clearTimeout(actionFlashTimer);
      window.removeEventListener("keydown", onKeyDown);
    }
  };
}