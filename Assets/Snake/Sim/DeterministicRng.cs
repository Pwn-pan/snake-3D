/// <summary>
/// 确定性伪随机数（xorshift32）。
///
/// 用途：贪吃蛇的食物生成必须可复现——服务端拿到「种子 + 移动轨迹」后，
/// 要能用完全相同的随机序列重放出完全相同的食物位置，才能独立算出真实分数。
///
/// 因此食物生成不能再用 UnityEngine.Random（它是全局状态，会被特效、
/// 镜头抖动、菜单演示等其它代码消耗掉，无法复现），必须换成这个独立实例。
///
/// 注意：C# 与 JavaScript 两端的实现必须逐位一致，
/// 改动本文件时务必同步 cloudfunctions/snake/lib/sim.js。
/// </summary>
public class DeterministicRng
{
    private uint state;

    /// <summary>xorshift32 的零状态是退化态，必须避开。</summary>
    private const uint FallbackSeed = 0x9E3779B9u;

    public DeterministicRng(uint seed)
    {
        state = seed == 0u ? FallbackSeed : seed;
    }

    public uint NextUInt()
    {
        unchecked
        {
            uint x = state;
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            state = x;
            return x;
        }
    }

    /// <summary>返回 [0, maxExclusive) 区间的整数。</summary>
    public int Range(int maxExclusive)
    {
        if (maxExclusive <= 0) return 0;
        return (int)(NextUInt() % (uint)maxExclusive);
    }
}
