using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

/// <summary>
/// C# ↔ JS 一致性交叉验证（C# 侧）。
///
/// 三层验证：
///   1) UnityReplica（复刻 SnakeGame 的真实行为）vs SnakeSim（服务端用的参考实现）
///      —— 这一层最关键：它保证服务端重放算出的分数 == 玩家真实得分
///   2) SnakeSim vs JS 实现 —— 保证服务端算的和客户端算的一致
///   3) TrailCodec 编解码自洽
///
/// 输出格式：每行一个 JSON 记录，供 tools/simcheck/check.js 比对。
/// </summary>
public static class Program
{
    public static int Main()
    {
        var sb = new StringBuilder();

        // 空轨迹专项检查：开局就撞墙、0 分结束的那一局。
        // C# 与 JS 必须编出完全一样的字符串，否则空局提交会被判为 bad trail。
        string emptyPacked = TrailCodec.Pack(new List<int>());
        if (emptyPacked != "AAA=")
        {
            Console.Error.WriteLine($"✗ 空轨迹编码应为 \"AAA=\"，实得 \"{emptyPacked}\"");
            return 1;
        }
        List<int> emptyDecoded;
        if (!TrailCodec.Unpack(emptyPacked, out emptyDecoded) || emptyDecoded.Count != 0)
        {
            Console.Error.WriteLine("✗ 空轨迹解码失败");
            return 1;
        }
        Console.Error.WriteLine("✅ 空轨迹编解码一致。\n");

        // 固定 RNG，保证每次跑出来的用例完全一样
        var rng = new DeterministicRng(12345u);
        int mismatch = 0;

        for (int c = 0; c < 60; c++)
        {
            int gridSize = (c % 3 == 0) ? 3 : (c % 3 == 1) ? 5 : 7;
            int difficulty = c % 3;
            uint seed = rng.NextUInt();
            if (seed == 0) seed = 1u;

            // 跑两遍：一份给 UnityReplica，一份给 SnakeSim，比较结果
            var replica = new UnityReplica(gridSize, difficulty, seed);
            var sim = new SnakeSim(gridSize, difficulty, seed);
            var trail = new List<int>();

            // 一半随机走位，一半贪心寻食（能吃到高分，覆盖高分区间）
            bool greedy = (c % 2) == 1;
            int stepBudget = greedy ? 3000 : 40 + rng.Range(400);
            int target = SnakeSim.TargetScoreFor(gridSize, difficulty);

            for (int s = 0; s < stepBudget; s++)
            {
                // 真实游戏里达成目标分就立刻结束，用例也要照做
                if (sim.Score >= target) break;

                int code = greedy ? GreedyStep(sim, replica, rng) : rng.Range(6);
                var step = SnakeSim.Decode(code);

                // 两边都走这一步，撞墙就都不动
                bool replicaMoved = replica.CommitStep(step);
                bool simMoved = sim.Step(code);

                if (replicaMoved != simMoved)
                {
                    Console.Error.WriteLine($"✗ case {c}: 移动结果不一致 replica={replicaMoved} sim={simMoved}");
                    mismatch++;
                    break;
                }
                if (replicaMoved) trail.Add(code);
            }

            // 核心断言：两边分数必须一致
            if (replica.score != sim.Score)
            {
                Console.Error.WriteLine($"✗ case {c}: 分数不一致 replica={replica.score} sim={sim.Score}");
                mismatch++;
            }
            if (replica.cells.Count != sim.Cells.Count)
            {
                Console.Error.WriteLine($"✗ case {c}: 身长不一致 replica={replica.cells.Count} sim={sim.Cells.Count}");
                mismatch++;
            }
            if (replica.foodCells.Count != sim.Foods.Count)
            {
                Console.Error.WriteLine($"✗ case {c}: 食物数不一致 replica={replica.foodCells.Count} sim={sim.Foods.Count}");
                mismatch++;
            }

            string packed = TrailCodec.Pack(trail);

            List<int> decoded;
            bool ok = TrailCodec.Unpack(packed, out decoded);

            sb.Append("{\"case\":").Append(c)
              .Append(",\"grid\":").Append(gridSize)
              .Append(",\"difficulty\":").Append(difficulty)
              .Append(",\"seed\":").Append(seed)
              .Append(",\"target\":").Append(SnakeSim.TargetScoreFor(gridSize, difficulty))
              .Append(",\"trail\":\"").Append(joined(trail))
              .Append("\",\"packed\":\"").Append(packed)
              .Append("\",\"score\":").Append(sim.Score)
              .Append(",\"steps\":").Append(sim.Steps)
              .Append(",\"replicaScore\":").Append(replica.score)
              .Append(",\"roundtrip\":").Append(ok && sameList(trail, decoded) ? "true" : "false")
              .Append("}\n");
        }

        Console.Out.Write(sb.ToString());

        if (mismatch > 0)
        {
            Console.Error.WriteLine($"\n❌ Unity 实际行为与 Sim 参考实现不一致（{mismatch} 处），服务端校验会误判！");
            return 1;
        }
        Console.Error.WriteLine("\n✅ Unity 实际行为与 Sim 参考实现完全一致。");
        return 0;
    }

    /// <summary>贪心走一步：挑一个最靠近食物且不会自杀的方向。</summary>
    static int GreedyStep(SnakeSim sim, UnityReplica replica, DeterministicRng rng)
    {
        var head = sim.Cells[0];
        int best = -1;
        int bestDist = int.MaxValue;

        for (int code = 0; code < 6; code++)
        {
            var v = SimVec3Decode(code);
            var next = new SimVec3(head.x + v.x, head.y + v.y, head.z + v.z);
            if (!sim.InBounds(next)) continue;
            if (sim.SelfHit(next)) continue;

            int dist = int.MaxValue;
            for (int i = 0; i < sim.Foods.Count; i++)
            {
                var f = sim.Foods[i];
                int d = Math.Abs(next.x - f.x) + Math.Abs(next.y - f.y) + Math.Abs(next.z - f.z);
                if (d < dist) dist = d;
            }
            if (dist < bestDist) { bestDist = dist; best = code; }
        }

        return best >= 0 ? best : rng.Range(6);
    }

    static SimVec3 SimVec3Decode(int code) => code switch
    {
        0 => new SimVec3(1, 0, 0),
        1 => new SimVec3(-1, 0, 0),
        2 => new SimVec3(0, 1, 0),
        3 => new SimVec3(0, -1, 0),
        4 => new SimVec3(0, 0, 1),
        5 => new SimVec3(0, 0, -1),
        _ => new SimVec3(1, 0, 0),
    };

    static string joined(List<int> list)
    {
        var sb = new StringBuilder();
        for (int i = 0; i < list.Count; i++)
        {
            if (i > 0) sb.Append(',');
            sb.Append(list[i].ToString(CultureInfo.InvariantCulture));
        }
        return sb.ToString();
    }

    static bool sameList(List<int> a, List<int> b)
    {
        if (a.Count != b.Count) return false;
        for (int i = 0; i < a.Count; i++) if (a[i] != b[i]) return false;
        return true;
    }
}
