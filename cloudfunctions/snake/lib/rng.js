'use strict';

/**
 * DeterministicRng —— 与 Unity 侧 Assets/Snake/Sim/DeterministicRng.cs 逐位一致。
 *
 * 贪吃蛇的食物生成必须可复现：服务端拿到「种子 + 移动轨迹」后，
 * 要能用完全相同的随机序列重放出完全相同的食物位置，才能独立算出真实分数。
 *
 * 改动本文件时务必同步 C# 版本。
 */
class DeterministicRng {
  constructor(seed) {
    const s = seed >>> 0;
    this.state = s === 0 ? 0x9e3779b9 : s;
  }

  nextUInt() {
    let x = this.state >>> 0;
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    this.state = x;
    return x;
  }

  /** 返回 [0, maxExclusive) 区间的整数 */
  range(maxExclusive) {
    if (maxExclusive <= 0) return 0;
    return this.nextUInt() % maxExclusive;
  }
}

module.exports = { DeterministicRng };
