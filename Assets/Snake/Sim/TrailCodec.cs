using System.Collections.Generic;

/// <summary>
/// 移动轨迹的编码格式。
///
/// 每一步只用 3 个二进制位（6 个方向），打包成字节后转 Base64。
/// 服务端解包后重放整局，自己算出真实分数，客户端报的分数只用来对照。
///
/// 格式：2 字节小端步数 + 方向比特流。
/// 步数前缀是必需的——否则末尾的填充比特会让解码方多算出一步，
/// 那一步是垃圾数据，会让服务端重放的结果和客户端对不上。
///
/// C# 与 JavaScript 两端的实现必须完全一致，
/// 改动时务必同步 cloudfunctions/snake/lib/trail.js。
/// </summary>
public static class TrailCodec
{
    private const int BitsPerStep = 3;

    /// <summary>一条轨迹允许的最大步数（防止超大载荷）。</summary>
    public const int MaxSteps = 65535;

    /// <summary>把方向序列打包成 Base64 字符串。</summary>
    public static string Pack(IReadOnlyList<int> steps)
    {
        int count = steps == null ? 0 : steps.Count;
        if (count > MaxSteps) count = MaxSteps;

        int byteCount = (count * BitsPerStep + 7) / 8;
        var bytes = new byte[2 + byteCount];

        bytes[0] = (byte)(count & 0xFF);
        bytes[1] = (byte)((count >> 8) & 0xFF);

        for (int i = 0; i < count; i++)
        {
            int value = steps[i] & 7;
            int bitPos = i * BitsPerStep;
            int byteIndex = 2 + (bitPos >> 3);
            int bitOffset = bitPos & 7;

            bytes[byteIndex] |= (byte)(value << bitOffset);
            if (bitOffset > 5)
                bytes[byteIndex + 1] |= (byte)(value >> (8 - bitOffset));
        }

        return System.Convert.ToBase64String(bytes);
    }

    /// <summary>解包 Base64 字符串；格式非法时返回 false。</summary>
    public static bool Unpack(string packed, out List<int> steps)
    {
        steps = new List<int>();
        if (string.IsNullOrEmpty(packed)) return true;

        byte[] bytes;
        try { bytes = System.Convert.FromBase64String(packed); }
        catch { return false; }

        if (bytes.Length < 2) return false;

        int count = bytes[0] | (bytes[1] << 8);
        if (count > MaxSteps) return false;

        int byteCount = (count * BitsPerStep + 7) / 8;
        if (bytes.Length < 2 + byteCount) return false;

        for (int i = 0; i < count; i++)
        {
            int bitPos = i * BitsPerStep;
            int byteIndex = 2 + (bitPos >> 3);
            int bitOffset = bitPos & 7;

            int value = bytes[byteIndex] >> bitOffset;
            if (bitOffset > 5)
                value |= (bytes[byteIndex + 1] & 0x3) << (8 - bitOffset);

            steps.Add(value & 7);
        }
        return true;
    }
}
