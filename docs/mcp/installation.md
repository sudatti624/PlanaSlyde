# 接続の手順

1. 「設定 → AI 連携(MCP)→ 設定を開く」で、サーバーを有効にします。
2. 「追加」から使うアプリを選びます。
3. 表示された設定をコピーして、AI アプリに登録します。**トークンはこの時だけ表示されます。**
4. プレゼンテーションを開いた状態で、AI アプリから話しかけます。

接続先は `http://127.0.0.1:6240/mcp`(Streamable HTTP)です。ポートは設定画面で変えられます。

以下の `<token>` は、手順 3 で表示されたトークンに置き換えます。

## Claude Code

```sh
claude mcp add --transport http planaslyde http://127.0.0.1:6240/mcp --header "Authorization: Bearer <token>"
```

## Codex

環境変数 `PLANASLYDE_TOKEN` にトークンを設定し、`~/.codex/config.toml` に追加します。

```toml
[mcp_servers.planaslyde]
url = "http://127.0.0.1:6240/mcp"
bearer_token_env_var = "PLANASLYDE_TOKEN"
```

## Cursor

`~/.cursor/mcp.json`

```json
{ "mcpServers": { "planaslyde": { "url": "http://127.0.0.1:6240/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

## Visual Studio Code

`.vscode/mcp.json`。共有するリポジトリには、トークンを含むファイルを入れないでください。

```json
{ "servers": { "planaslyde": { "type": "http", "url": "http://127.0.0.1:6240/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

## そのほかのアプリ

Streamable HTTP と独自ヘッダーに対応していれば、上の接続先と `Authorization: Bearer <token>` で接続できます。

## 確認の状況

実際のアプリで接続を確認したのは Claude Code だけです。ほかの設定例は、各アプリの説明をもとにしています(2026 年 12 月時点)。
