using System;
using System.Collections.Generic;

/// <summary>
/// 「Unity 侧行为复刻版」——把 SnakeGame.cs 的真实规则原样搬过来，
/// 只把 Vector3Int 换成 SimVec3、Mathf 换成等价实现。
///
/// 存在的意义：验证 Sim 参考实现（Serve 端重放用的那份）
/// 与 Unity 实际跑出来的那份**行为完全一致**。
///
/// 一致 ⇒ 服务端重放算出的分数 == 玩家真实得分。
/// 不一致 ⇒ 服务端会把正常玩家的成绩判成作弊。
///
/// 这份代码是 SnakeGame.cs 的副本，改那边就要同步改这里。
/// </summary>
public class UnityReplica
{
    public int gridSize;
    public int initialLength;
    public int foodCount;

    public int score;
    public int Steps;

    public readonly List<SimVec3> cells = new List<SimVec3>();
    public readonly List<SimVec3> foodCells = new List<SimVec3>();

    private readonly DeterministicRng foodRng;
    private Vector3IntLite dir;
    private int verticalMode;

    /// <summary>Unity 侧 Mathf.RoundToInt 的等价实现（.5 取偶数）。</summary>
    public static int RoundToIntEven(float f)
    {
        int floor = (int)Math.Floor(f);
        float diff = f - floor;
        if (diff > 0.5f) return floor + 1;
        if (diff < 0.5f) return floor;
        return (floor % 2 == 0) ? floor : floor + 1;
    }

    public UnityReplica(int gridSize, int difficulty, uint seed)
    {
        this.gridSize = gridSize;
        // 对齐 GameSettings.InitialLength 与 Mathf.Clamp
        int raw = difficulty == 0 ? 1 : difficulty == 1 ? 3 : 5;
        this.initialLength = raw < 1 ? 1 : (raw > gridSize ? gridSize : raw);
        this.foodCount = gridSize <= 3 ? 1 : gridSize <= 5 ? 2 : 3;

        foodRng = new DeterministicRng(seed);
        dir = new Vector3IntLite(1, 0, 0);
        verticalMode = 0;

        // 对齐 ResetSnake()：只在正中放一个蛇头
        int mid = gridSize / 2;
        cells.Add(new SimVec3(mid, mid, mid));

        // 对齐 RefreshFoods()
        RefreshFoods();
    }

    private void RefreshFoods()
    {
        foodCells.Clear();
        for (int i = 0; i < foodCount; i++) SpawnExtraFood();
    }

    // 对齐 SnakeGame.SpawnExtraFood()
    private void SpawnExtraFood()
    {
        int guard = 0;
        while (guard++ < 5000)
        {
            var c = new SimVec3(
                foodRng.Range(gridSize),
                foodRng.Range(gridSize),
                foodRng.Range(gridSize));
            if (cells.Contains(c)) continue;
            if (foodCells.Contains(c)) continue;
            foodCells.Add(c);
            return;
        }
    }

    private bool InBounds(SimVec3 c) =>
        c.x >= 0 && c.x < gridSize && c.y >= 0 && c.y < gridSize && c.z >= 0 && c.z < gridSize;

    // 对齐 SnakeGame.SelfHit()：不计尾节点（这一轮它会移走）
    private bool SelfHit(SimVec3 cell)
    {
        for (int i = 0; i < cells.Count - 1; i++)
            if (cells[i].Equals(cell)) return true;
        return false;
    }

    private SimVec3 StepDir() =>
        verticalMode > 0 ? new SimVec3(0, 1, 0) :
        verticalMode < 0 ? new SimVec3(0, -1, 0) : new SimVec3(dir.x, dir.y, dir.z);

    /// <summary>
    /// 对齐 SnakeGame.CommitStep()。
    /// 返回 false 表示这一步撞墙/自撞（蛇没动），调用方应当跳过记录。
    /// </summary>
    public bool CommitStep(SimVec3 step)
    {
        var next = new SimVec3(cells[0].x + step.x, cells[0].y + step.y, cells[0].z + step.z);

        if (!InBounds(next)) return false;
        if (SelfHit(next)) return false;

        bool eating = foodCells.Contains(next);

        cells.Insert(0, next);
        Steps++;

        bool needsGrowth = cells.Count <= initialLength && initialLength > 1;
        if (eating)
        {
            score++;
            foodCells.Remove(next);
            SpawnExtraFood();
        }

        if (!eating && !needsGrowth) cells.RemoveAt(cells.Count - 1);

        return true;
    }

    /// <summary>设置方向（仅测试用）。</summary>
    public void SetDirection(int x, int y, int z)
    {
        dir = new Vector3IntLite(x, y, z);
    }

    private struct Vector3IntLite
    {
        public int x, y, z;
        public Vector3IntLite(int x, int y, int z) { this.x = x; this.y = y; this.z = z; }
    }
}
