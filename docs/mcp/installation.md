# 接続の手順

1. 「設定 → AI 連携(MCP)→ 設定を開く」で、サーバーを有効にします。
2. 「追加」から使うアプリを選びます。
3. 表示された設定をコピーして、AI アプリに登録します。**トークンはこの時だけ表示されます。**
4. プレゼンテーションを開いた状態で、AI アプリから話しかけます。

接続先は `http://127.0.0.1:6240/mcp`(Streamable HTTP)です。ポートは設定画面で変えられます。

以下の `<token>` は、手順 3 で表示されたトークンに置き換えます。

## 自動で設定する

Claude Desktop と Cursor は、この PC に入っていれば「自動で設定する」を選べます。設定ファイルに `planaslyde` の項目だけを書き足し、元のファイルの控えを同じ場所に `.json.planaslyde-backup` として残します。コメントを含むなど、ふつうの JSON でないファイルは変更しません。

## Claude Desktop

プログラムを起動する方式(stdio)だけに対応しているため、PlanaSlyde 自身を中継役として登録します。中継役は画面を開かず、起動中の PlanaSlyde へ取り次ぐだけです。

```json
{ "mcpServers": { "planaslyde": { "command": "<planaslyde.exe の場所>", "args": ["--mcp-stdio"], "env": { "PLANASLYDE_TOKEN": "<token>" } } } }
```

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

実際のアプリで接続を確認したのは Claude Code だけです。Claude Desktop の方式は、テスト用のプログラムから中継役を動かして確かめました。自動の設定は、テスト用のファイルだけで確かめています。ほかの設定例は、各アプリの説明をもとにしています(2026 年 12 月時点)。
