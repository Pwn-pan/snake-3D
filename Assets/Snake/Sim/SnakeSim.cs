using System;
using System.Collections.Generic;

/// <summary>
/// 三维整数坐标。刻意不依赖 UnityEngine，方便在 .NET 控制台里跑服务端重放测试。
/// </summary>
public struct SimVec3 : IEquatable<SimVec3>
{
    public int x, y, z;

    public SimVec3(int x, int y, int z)
    {
        this.x = x;
        this.y = y;
        this.z = z;
    }

    public bool Equals(SimVec3 other) => x == other.x && y == other.y && z == other.z;

    public override bool Equals(object obj) => obj is SimVec3 v && Equals(v);

    public override int GetHashCode() => (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);

    public override string ToString() => $"({x},{y},{z})";
}

/// <summary>
/// 移动方向编码。与 Unity 侧的 Vector3Int 单位向量一一对应。
/// </summary>
public enum SimDir
{
    PlusX = 0,
    MinusX = 1,
    PlusY = 2,
    MinusY = 3,
    PlusZ = 4,
    MinusZ = 5,
}

/// <summary>
/// 贪吃蛇规则的「参考实现」：服务端用它重放客户端的移动轨迹，独立算出真实分数。
///
/// 这份代码是 SnakeGame.cs 的镜像，任何规则改动都必须同步两边，
/// 否则服务端算出的分数会和客户端对不上（客户端侧有自校验兜底）。
///
/// 规则要点（与 SnakeGame.CommitStep / SpawnExtraFood 对齐）：
///   · 出生在地图正中，身体只有一个头
///   · 身体逐节长出，长到 initialLength 节后不再增长；吃到食物再 +1 节
///   · 撞墙或咬到自己 → 这一步不移动（调用方负责宽限期处理）
///   · 食物生成：随机取点，避开身体与已有食物，最多试 5000 次
/// </summary>
public class SnakeSim
{
    public const int MaxFoodSpawnAttempts = 5000;

    public int GridSize { get; }
    public int InitialLength { get; }
    public int FoodCount { get; }

    /// <summary>已经吃到的食物数，即真实得分。</summary>
    public int Score { get; private set; }

    /// <summary>成功移动的步数（撞墙/自撞的那一步不计入）。</summary>
    public int Steps { get; private set; }

    /// <summary>蛇身，头在 index 0。</summary>
    public readonly List<SimVec3> Cells = new List<SimVec3>();

    /// <summary>当前存在的食物格。</summary>
    public readonly List<SimVec3> Foods = new List<SimVec3>();

    private readonly DeterministicRng rng;

    public SnakeSim(int gridSize, int difficulty, uint seed)
    {
        GridSize = gridSize;
        InitialLength = Clamp(InitialLengthFor(difficulty), 1, gridSize);
        FoodCount = FoodCountFor(gridSize);
        rng = new DeterministicRng(seed);

        int mid = gridSize / 2;
        Cells.Add(new SimVec3(mid, mid, mid));
        ResetFoods();
    }

    // ---------------- 规则参数 ----------------

    /// <summary>与 GameSettings.InitialLength 一致：简单 1 / 普通 3 / 困难 5。</summary>
    public static int InitialLengthFor(int difficulty) =>
        difficulty == 0 ? 1 : difficulty == 1 ? 3 : 5;

    /// <summary>与 SnakeGame.FoodCountForSize 一致。</summary>
    public static int FoodCountFor(int size) => size <= 3 ? 1 : size <= 5 ? 2 : 3;

    /// <summary>与 SnakeGame.TargetForSize 一致（Mathf.RoundToInt 采用「四舍六入五成双」）。</summary>
    public static int TargetScoreFor(int size, int difficulty)
    {
        float pct = difficulty == 0 ? 0.20f : difficulty == 1 ? 0.30f : 0.50f;
        return RoundToIntEven((float)(size * size * size) * pct);
    }

    /// <summary>Unity Mathf.RoundToInt 的语义：恰好 .5 时取偶数。</summary>
    public static int RoundToIntEven(float f)
    {
        int floor = (int)System.Math.Floor(f);
        float diff = f - floor;
        if (diff > 0.5f) return floor + 1;
        if (diff < 0.5f) return floor;
        return (floor % 2 == 0) ? floor : floor + 1;
    }

    static int Clamp(int v, int lo, int hi) => v < lo ? lo : (v > hi ? hi : v);

    // ---------------- 方向 ----------------

    public static bool TryEncode(SimVec3 step, out int code)
    {
        switch (step.x)
        {
            case > 0: code = (int)SimDir.PlusX; return true;
            case < 0: code = (int)SimDir.MinusX; return true;
        }
        switch (step.y)
        {
            case > 0: code = (int)SimDir.PlusY; return true;
            case < 0: code = (int)SimDir.MinusY; return true;
        }
        switch (step.z)
        {
            case > 0: code = (int)SimDir.PlusZ; return true;
            case < 0: code = (int)SimDir.MinusZ; return true;
        }
        code = 0;
        return false;
    }

    public static SimVec3 Decode(int code) => code switch
    {
        (int)SimDir.PlusX => new SimVec3(1, 0, 0),
        (int)SimDir.MinusX => new SimVec3(-1, 0, 0),
        (int)SimDir.PlusY => new SimVec3(0, 1, 0),
        (int)SimDir.MinusY => new SimVec3(0, -1, 0),
        (int)SimDir.PlusZ => new SimVec3(0, 0, 1),
        (int)SimDir.MinusZ => new SimVec3(0, 0, -1),
        _ => new SimVec3(1, 0, 0),
    };

    // ---------------- 移动 ----------------

    public bool InBounds(SimVec3 c) =>
        c.x >= 0 && c.x < GridSize &&
        c.y >= 0 && c.y < GridSize &&
        c.z >= 0 && c.z < GridSize;

    /// <summary>撞到自己？尾节点这一轮会移走，所以不算撞。</summary>
    public bool SelfHit(SimVec3 c)
    {
        for (int i = 0; i < Cells.Count - 1; i++)
            if (Cells[i].Equals(c)) return true;
        return false;
    }

    /// <summary>
    /// 走一步。返回 false 表示这一步撞墙或自撞（蛇没有移动），
    /// 真实游戏里此时进入宽限期。
    /// </summary>
    public bool Step(int dirCode)
    {
        SimVec3 step = Decode(dirCode);
        SimVec3 next = new SimVec3(Cells[0].x + step.x, Cells[0].y + step.y, Cells[0].z + step.z);

        if (!InBounds(next)) return false;
        if (SelfHit(next)) return false;

        bool eating = Contains(Foods, next);

        Cells.Insert(0, next);
        Steps++;

        // 身体还在长个阶段，或这一口吃到了食物 → 保留尾巴（变长一节）
        bool growing = Cells.Count <= InitialLength && InitialLength > 1;
        if (eating)
        {
            Score++;
            Foods.Remove(next);
            SpawnFood();
        }
        if (!eating && !growing) Cells.RemoveAt(Cells.Count - 1);

        return true;
    }

    private static bool Contains(List<SimVec3> list, SimVec3 v)
    {
        for (int i = 0; i < list.Count; i++)
            if (list[i].Equals(v)) return true;
        return false;
    }

    private void ResetFoods()
    {
        Foods.Clear();
        for (int i = 0; i < FoodCount; i++) SpawnFood();
    }

    private void SpawnFood()
    {
        for (int attempt = 0; attempt < MaxFoodSpawnAttempts; attempt++)
        {
            var c = new SimVec3(
                rng.Range(GridSize),
                rng.Range(GridSize),
                rng.Range(GridSize));
            if (Contains(Cells, c)) continue;
            if (Contains(Foods, c)) continue;
            Foods.Add(c);
            return;
        }
    }
}
