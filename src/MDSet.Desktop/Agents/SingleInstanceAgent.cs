using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using MDSet.Core.Models;

namespace MDSet.Desktop.Agents;

/// <summary> 单实例守护与命名管道激活代理（阻止重复托盘图标，转发双击的 .mdset / *.mdset.zip 路径） </summary>
public sealed class SingleInstanceAgent : IDisposable {
    private const string MutexName = @"Local\MDSetStudio_SingleInstance_Mutex_v1";
    private const string PipeName = "MDSetStudio_SingleInstance_Pipe_v1";

    private Mutex? _mutex;
    private CancellationTokenSource? _cts;
    private Task? _listenTask;
    private bool _disposed;

    public bool IsPrimaryInstance { get; private set; }

    /// <summary> 当副实例转发激活指令及命令行参数时触发 </summary>
    public event Action<string[]>? ActivationReceivedEvt;

    /// <summary> 尝试抢占全局单实例互斥锁；若已有实例运行则转发参数并返回 false </summary>
    public bool TryAcquireOrForward(string[] args) {
        _mutex = new Mutex(initiallyOwned: true, name: MutexName, out bool createdNew);
        if (createdNew) {
            IsPrimaryInstance = true;
            StartPipeServer();
            return true;
        }

        IsPrimaryInstance = false;
        ForwardArgsToPrimary(args);
        return false;
    }

    public void Dispose() {
        if (_disposed) {
            return;
        }

        _disposed = true;
        _cts?.Cancel();
        _cts?.Dispose();
        if (IsPrimaryInstance && _mutex != null) {
            try {
                _mutex.ReleaseMutex();
            }
            catch {
                // 忽略跨线程退出释放异常
            }
        }

        _mutex?.Dispose();
    }

    private void StartPipeServer() {
        _cts = new CancellationTokenSource();
        CancellationToken token = _cts.Token;
        _listenTask = Task.Run(async () => {
            while (!token.IsCancellationRequested) {
                try {
                    await using NamedPipeServerStream server = new(
                        PipeName,
                        PipeDirection.In,
                        maxNumberOfServerInstances: 1,
                        PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous);

                    await server.WaitForConnectionAsync(token);
                    using StreamReader reader = new(server, Encoding.UTF8);
                    string payload = await reader.ReadToEndAsync(token);
                    string[] forwardedArgs = string.IsNullOrWhiteSpace(payload)
                        ? Array.Empty<string>()
                        : (JsonSerializer.Deserialize<string[]>(payload, WorkspaceJsonDefaults.Options) ?? Array.Empty<string>());

                    ActivationReceivedEvt?.Invoke(forwardedArgs);
                }
                catch (OperationCanceledException) {
                    break;
                }
                catch {
                    await Task.Delay(150, token).ConfigureAwait(false);
                }
            }
        }, token);
    }

    private static void ForwardArgsToPrimary(string[] args) {
        try {
            using NamedPipeClientStream client = new(".", PipeName, PipeDirection.Out);
            client.Connect(timeout: 1500);
            string json = JsonSerializer.Serialize(args, WorkspaceJsonDefaults.Options);
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            client.Write(bytes, 0, bytes.Length);
            client.Flush();
        }
        catch {
            // 忽略主实例正在退出时的管道超时
        }
    }
}
