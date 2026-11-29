'use strict';

/**
 * TrailCodec —— 与 Unity 侧 Assets/Snake/Sim/TrailCodec.cs 完全一致。
 *
 * 每一步 3 个二进制位（6 个方向），打包成字节后转 Base64。
 *
 * 格式：2 字节小端步数 + 方向比特流。
 * 步数前缀是必需的——否则末尾的填充比特会让解码方多算出一步，
 * 那一步是垃圾数据，会让服务端重放的结果和客户端对不上。
 *
 * 改动本文件时务必同步 C# 版本。
 */
const BITS_PER_STEP = 3;
const MAX_STEPS = 65535;

function pack(steps) {
  const list = steps || [];
  const count = Math.min(list.length, MAX_STEPS);

  const byteCount = Math.ceil((count * BITS_PER_STEP) / 8);
  const bytes = Buffer.alloc(2 + byteCount);

  bytes[0] = count & 0xff;
  bytes[1] = (count >> 8) & 0xff;

  for (let i = 0; i < count; i++) {
    const value = list[i] & 7;
    const bitPos = i * BITS_PER_STEP;
    const byteIndex = 2 + (bitPos >> 3);
    const bitOffset = bitPos & 7;

    bytes[byteIndex] |= (value << bitOffset) & 0xff;
    if (bitOffset > 5) {
      bytes[byteIndex + 1] |= (value >> (8 - bitOffset)) & 0xff;
    }
  }

  return bytes.toString('base64');
}

function unpack(packed) {
  if (!packed) return { ok: true, steps: [] };

  let bytes;
  try {
    bytes = Buffer.from(packed, 'base64');
  } catch {
    return { ok: false, steps: [] };
  }

  // Base64 解码必须能还原成合法字节，否则视为伪造
  if (bytes.toString('base64').replace(/=+$/, '') !== packed.replace(/=+$/, '')) {
    return { ok: false, steps: [] };
  }

  if (bytes.length < 2) return { ok: false, steps: [] };

  const count = bytes[0] | (bytes[1] << 8);
  if (count > MAX_STEPS) return { ok: false, steps: [] };

  const byteCount = Math.ceil((count * BITS_PER_STEP) / 8);
  if (bytes.length < 2 + byteCount) return { ok: false, steps: [] };

  const steps = [];
  for (let i = 0; i < count; i++) {
    const bitPos = i * BITS_PER_STEP;
    const byteIndex = 2 + (bitPos >> 3);
    const bitOffset = bitPos & 7;

    let value = bytes[byteIndex] >> bitOffset;
    if (bitOffset > 5) {
      value |= (bytes[byteIndex + 1] & 0x3) << (8 - bitOffset);
    }
    steps.push(value & 7);
  }

  return { ok: true, steps };
}

module.exports = { pack, unpack, BITS_PER_STEP, MAX_STEPS };
