using System.Text;
using MDSet.Cli.Controllers;

namespace MDSet.Cli;

/// <summary> MDSet Agent Bridge CLI 程序入口（强制无 BOM UTF-8 控制台编码） </summary>
public static class Program {
    public static int Main(string[] args) {
        Encoding utf8NoBom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
        Console.OutputEncoding = utf8NoBom;
        Console.InputEncoding = utf8NoBom;
        return CliCommandRouterController.Execute(args);
    }
}
