# AI 連携(MCP)

PlanaSlyde は [Model Context Protocol](https://modelcontextprotocol.io/)(MCP)のサーバーを内蔵しています。Claude Code などの AI アプリから、開いているプレゼンテーションを読み取り、編集できます。

- 初期状態では**無効**です。使わなくても、すべての編集機能を利用できます。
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

アニメーション、動画・音声、表・グラフ、書き出しは、PlanaSlyde 本体にまだないため操作できません。Claude Desktop など stdio だけに対応するアプリへの接続と、AI アプリの設定の自動化も未対応です。
