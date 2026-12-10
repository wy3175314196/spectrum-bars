using System.Buffers.Binary;
using System.Text.Json;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace LoopbackCapture;

/// <summary>
/// 原生 WASAPI loopback 采集进程。
///
/// 用法：
///   loopback-capture --list              列出活动的输出设备（JSON，写 stdout）
///   loopback-capture [--device &lt;id&gt;]    采集指定设备（缺省为系统默认输出）
///
/// 约定：
///   stdout  连续的 float32 小端单声道 PCM，采样率等于设备混音格式的采样率
///   stderr  每行一个 JSON 事件：started / stopped / error
///   stdin   父进程关闭 stdin 即表示请求退出（正常退出，退出码 0）
///
/// 关键点：loopback 只能用设备自身的混音格式初始化（多声道设备不接受 2 声道），
/// 所以这里按设备混音格式打开，再取前两个声道降混成单声道。
/// 系统没有程序播放音频时，loopback 流不产生数据，此时不输出任何 PCM。
///
/// 关于 JSON：**不要用 JsonSerializer.Serialize(匿名对象)**。
/// 它依赖反射，发布时开启 PublishTrimmed 会把元数据裁掉，
/// 运行时静默产出空对象或抛异常。这里统一走手写拼装 + JsonEncodedText 转义，
/// 没有任何反射，裁剪后行为完全一致。
/// </summary>
internal static class Program
{
    /// <summary>
    /// 攒满多少帧写一次 stdout。
    ///
    /// 这个值直接决定额外延迟：WASAPI 按设备周期（通常 10ms 上下）回调，
    /// 攒满才写就等于把采集到的数据在内存里多压这么久。2048 帧在 48kHz 下是 42.7ms，
    /// 整条链路的延迟几乎翻倍；512 帧约 10.7ms，IPC 次数从 23 次/秒升到 90 次/秒，
    /// 对主进程来说是可忽略的开销。
    /// </summary>
    private const int ChunkFrames = 512;
    private static readonly Guid IeeeFloatSubFormat = new("00000003-0000-0010-8000-00aa00389b71");

    /// <summary>转义成带引号的 JSON 字符串字面量</summary>
    private static string Q(string? value) => "\"" + JsonEncodedText.Encode(value ?? string.Empty).Value + "\"";

    private static int Main(string[] args)
    {
        if (Array.IndexOf(args, "--list") >= 0) return ListDevices();
        return Capture(Option(args, "--device"));
    }

    private static string? Option(string[] args, string name)
    {
        var index = Array.IndexOf(args, name);
        return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
    }

    private static int ListDevices()
    {
        try
        {
            using var enumerator = new MMDeviceEnumerator();
            var defaultDevice = enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Console);
            var devices = enumerator
                .EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active)
                .Select(device => "{\"id\":" + Q(device.ID) +
                    ",\"name\":" + Q(device.FriendlyName) +
                    ",\"isDefault\":" + (device.ID == defaultDevice.ID ? "true" : "false") + "}")
                .ToArray();
            Console.Out.WriteLine("{\"devices\":[" + string.Join(",", devices) + "]}");
            return 0;
        }
        catch (Exception ex)
        {
            Emit("{\"event\":\"error\",\"message\":" + Q(ex.Message) + "}");
            return 2;
        }
    }

    private static int Capture(string? deviceId)
    {
        using var enumerator = new MMDeviceEnumerator();
        MMDevice device;
        try
        {
            device = deviceId is null
                ? enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Console)
                : enumerator.GetDevice(deviceId);
            if (device.State != DeviceState.Active)
            {
                Emit("{\"event\":\"error\",\"message\":" + Q("输出设备未处于活动状态") + "}");
                return 2;
            }
        }
        catch (Exception ex)
        {
            Emit("{\"event\":\"error\",\"message\":" + Q(ex.Message) + "}");
            return 2;
        }

        WasapiRecorder recorder;
        try
        {
            recorder = new WasapiRecorderBuilder()
                .WithDevice(device)
                .WithSharedMode()
                .WithLoopbackCapture()
                .Build();
        }
        catch (Exception ex)
        {
            Emit("{\"event\":\"error\",\"message\":" + Q(ex.Message) + "}");
            return 2;
        }

        using (recorder)
        {
            var format = recorder.WaveFormat;
            var sampleSize = format.BitsPerSample / 8;
            var isFloat = IsFloat(format);
            var chunk = new byte[ChunkFrames * sizeof(float)];
            var filled = 0;
            var requested = false;

            Emit("{\"event\":\"started\"" +
                ",\"sampleRate\":" + format.SampleRate +
                ",\"channels\":" + format.Channels +
                ",\"bitsPerSample\":" + format.BitsPerSample +
                ",\"deviceId\":" + Q(device.ID) +
                ",\"deviceName\":" + Q(device.FriendlyName) + "}");

            using var stdout = Console.OpenStandardOutput();

            recorder.DataAvailable += (buffer, flags, _, _) =>
            {
                var silent = (flags & AudioClientBufferFlags.Silent) != 0;
                var frames = buffer.Length / format.BlockAlign;
                for (var frame = 0; frame < frames; frame++)
                {
                    var mono = 0f;
                    if (!silent)
                    {
                        var offset = frame * format.BlockAlign;
                        var left = ReadSample(buffer.Slice(offset, sampleSize), sampleSize, isFloat);
                        var right = format.Channels > 1
                            ? ReadSample(buffer.Slice(offset + sampleSize, sampleSize), sampleSize, isFloat)
                            : left;
                        mono = (left + right) * 0.5f;
                    }
                    BinaryPrimitives.WriteSingleLittleEndian(chunk.AsSpan(filled * sizeof(float)), mono);
                    if (++filled != ChunkFrames) continue;
                    stdout.Write(chunk, 0, filled * sizeof(float));
                    filled = 0;
                }
            };

            recorder.RecordingStopped += (_, e) =>
            {
                if (requested) Environment.Exit(0);
                Emit("{\"event\":\"stopped\",\"reason\":" + Q(e.Exception?.Message ?? "捕获已停止") + "}");
                Environment.Exit(1);
            };

            try
            {
                recorder.StartRecording();
            }
            catch (Exception ex)
            {
                Emit("{\"event\":\"error\",\"message\":" + Q(ex.Message) + "}");
                return 2;
            }

            // 父进程关闭 stdin 即表示请求退出
            using var stdin = Console.OpenStandardInput();
            var probe = new byte[1];
            while (stdin.Read(probe, 0, 1) > 0)
            {
            }

            requested = true;
            try
            {
                recorder.StopRecording();
            }
            catch
            {
                // 已经在停止
            }
        }

        return 0;
    }

    private static bool IsFloat(WaveFormat format) =>
        format.Encoding == WaveFormatEncoding.IeeeFloat ||
        (format is WaveFormatExtensible extensible && extensible.SubFormat == IeeeFloatSubFormat);

    private static float ReadSample(ReadOnlySpan<byte> span, int sampleSize, bool isFloat)
    {
        if (isFloat) return sampleSize == 4 ? BinaryPrimitives.ReadSingleLittleEndian(span) : 0f;
        switch (sampleSize)
        {
            case 2:
                return BinaryPrimitives.ReadInt16LittleEndian(span) / 32768f;
            case 3:
            {
                var value = span[0] | (span[1] << 8) | (span[2] << 16);
                if ((value & 0x800000) != 0) value |= unchecked((int)0xFF000000);
                return value / 8388608f;
            }
            case 4:
                return BinaryPrimitives.ReadInt32LittleEndian(span) / 2147483648f;
            default:
                return 0f;
        }
    }

    /// <summary>写一行 JSON 事件到 stderr（payload 必须是已经拼好的 JSON 文本）</summary>
    private static void Emit(string json)
    {
        Console.Error.WriteLine(json);
        Console.Error.Flush();
    }
}
