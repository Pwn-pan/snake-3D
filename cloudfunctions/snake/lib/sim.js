'use strict';

/**
 * SnakeSim —— 贪吃蛇规则的「参考实现」，与 Unity 侧 Assets/Snake/Sim/SnakeSim.cs 完全一致。
 *
 * 服务端用它重放客户端提交的移动轨迹，独立算出真实分数。
 * 客户端上报的分数只用于对照；两者不一致时以服务端重放结果为准。
 *
 * 规则要点（与 SnakeGame.CommitStep / SpawnExtraFood 对齐）：
 *   · 出生在地图正中，身体只有一个头
 *   · 身体逐节长出，长到 initialLength 节后不再增长；吃到食物再 +1 节
 *   · 撞墙或咬到自己 → 这一步不移动（真实游戏里进入宽限期）
 *   · 食物生成：随机取点，避开身体与已有食物，最多试 5000 次
 *
 * 改动本文件时务必同步 C# 版本。
 */
const { DeterministicRng } = require('./rng');

const MAX_FOOD_SPAWN_ATTEMPTS = 5000;

const DIR = {
  PLUS_X: 0,
  MINUS_X: 1,
  PLUS_Y: 2,
  MINUS_Y: 3,
  PLUS_Z: 4,
  MINUS_Z: 5,
};

const DIR_VECTORS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/** 与 GameSettings.InitialLength 一致：简单 1 / 普通 3 / 困难 5。 */
function initialLengthFor(difficulty) {
  if (difficulty === 0) return 1;
  if (difficulty === 1) return 3;
  return 5;
}

/** 与 SnakeGame.FoodCountForSize 一致。 */
function foodCountFor(size) {
  if (size <= 3) return 1;
  if (size <= 5) return 2;
  return 3;
}

/**
 * Unity Mathf.RoundToInt 的语义：恰好 .5 时取偶数。
 * （Math.round 在 .5 时一律进位，和 Unity 不一样，不能直接用。）
 */
function roundToIntEven(f) {
  const floor = Math.floor(f);
  const diff = f - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** 与 SnakeGame.TargetForSize 一致。 */
function targetScoreFor(size, difficulty) {
  const pct = difficulty === 0 ? 0.2 : difficulty === 1 ? 0.3 : 0.5;
  return roundToIntEven(size * size * size * pct);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function key(x, y, z) {
  return `${x},${y},${z}`;
}

class SnakeSim {
  constructor(gridSize, difficulty, seed) {
    this.gridSize = gridSize;
    this.difficulty = difficulty;
    this.initialLength = clamp(initialLengthFor(difficulty), 1, gridSize);
    this.foodCount = foodCountFor(gridSize);
    this.score = 0;
    this.steps = 0;
    this.cells = [];
    this.foods = [];
    this.rng = new DeterministicRng(seed);

    const mid = Math.floor(gridSize / 2);
    this.cells.push([mid, mid, mid]);
    this.resetFoods();
  }

  inBounds(c) {
    return (
      c[0] >= 0 && c[0] < this.gridSize &&
      c[1] >= 0 && c[1] < this.gridSize &&
      c[2] >= 0 && c[2] < this.gridSize
    );
  }

  /** 撞到自己？尾节点这一轮会移走，所以不算撞。 */
  selfHit(c) {
    for (let i = 0; i < this.cells.length - 1; i++) {
      const cell = this.cells[i];
      if (cell[0] === c[0] && cell[1] === c[1] && cell[2] === c[2]) return true;
    }
    return false;
  }

  /**
   * 走一步。返回 false 表示这一步撞墙或自撞（蛇没有移动）。
   */
  step(dirCode) {
    const vec = DIR_VECTORS[dirCode] || DIR_VECTORS[DIR.PLUS_X];
    const head = this.cells[0];
    const next = [head[0] + vec[0], head[1] + vec[1], head[2] + vec[2]];

    if (!this.inBounds(next)) return false;
    if (this.selfHit(next)) return false;

    const eating = this.foods.some((f) => f[0] === next[0] && f[1] === next[1] && f[2] === next[2]);

    this.cells.unshift(next);
    this.steps++;

    const growing = this.cells.length <= this.initialLength && this.initialLength > 1;
    if (eating) {
      this.score++;
      this.foods = this.foods.filter((f) => f[0] !== next[0] || f[1] !== next[1] || f[2] !== next[2]);
      this.spawnFood();
    }
    if (!eating && !growing) this.cells.pop();

    return true;
  }

  resetFoods() {
    this.foods = [];
    for (let i = 0; i < this.foodCount; i++) this.spawnFood();
  }

  spawnFood() {
    for (let attempt = 0; attempt < MAX_FOOD_SPAWN_ATTEMPTS; attempt++) {
      const c = [
        this.rng.range(this.gridSize),
        this.rng.range(this.gridSize),
        this.rng.range(this.gridSize),
      ];
      if (this.cells.some((cell) => cell[0] === c[0] && cell[1] === c[1] && cell[2] === c[2])) continue;
      if (this.foods.some((f) => f[0] === c[0] && f[1] === c[1] && f[2] === c[2])) continue;
      this.foods.push(c);
      return;
    }
  }
}

/**
 * 重放一整局，返回算出的分数与合法性。
 * ok=false 表示轨迹本身非法（撞墙/自撞却仍继续），应当直接拒绝。
 */
function replay(gridSize, difficulty, seed, steps) {
  const sim = new SnakeSim(gridSize, difficulty, seed);
  for (let i = 0; i < steps.length; i++) {
    if (!sim.step(steps[i])) {
      return { ok: false, score: 0, steps: i, reason: 'illegal-move' };
    }
  }
  return { ok: true, score: sim.score, steps: sim.steps, reason: null };
}

module.exports = {
  SnakeSim,
  replay,
  initialLengthFor,
  foodCountFor,
  targetScoreFor,
  roundToIntEven,
  DIR,
  MAX_FOOD_SPAWN_ATTEMPTS,
};
