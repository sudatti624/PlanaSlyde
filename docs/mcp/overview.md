# AI 連携(MCP)

Claude Code などの AI アプリに、今開いているスライドの内容を確認したり、編集したりするよう頼めます。接続には、PlanaSlyde に組み込まれた [Model Context Protocol](https://modelcontextprotocol.io/)(MCP)サーバーを使います。

- 初期設定では連携はオフです。AI アプリを接続しなくても、すべての編集機能を使えます。
- 追加のインストールやアカウント登録は不要です。AI アプリの利用料金は、そのアプリの契約によります。
- AI の変更はその場で画面に反映され、普段の操作と同じように元に戻せます。

> **データの送信について**: 接続した AI アプリは、許可した範囲でスライドの文章や画像を読み取ります。その内容は、AI アプリの提供元へ送信されることがあります。PlanaSlyde 自身が外部へ送信することはありません。

| 文書 | 内容 |
| --- | --- |
| [installation.md](installation.md) | 接続の手順 |
| [examples.md](examples.md) | 使い方の例 |
| [permissions.md](permissions.md) | 権限 |
| [tools.md](tools.md) | ツールの一覧 |
| [resources.md](resources.md) | 情報の取得方法 |
| [security.md](security.md) | 安全対策と限界 |
| [troubleshooting.md](troubleshooting.md) | 困ったとき |
| [architecture.md](architecture.md) | 仕組み |

## まだできないこと

動画と音声の追加はできません(利用者が追加したものの再生設定は変えられます)。Codex、Claude Code、Visual Studio Code の設定は、表示された内容を自分で登録してください。
