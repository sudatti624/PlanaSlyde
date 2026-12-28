# MCP の仕組み

```mermaid
flowchart LR
  client["AI アプリ"] -->|"HTTP 127.0.0.1"| server["server.rs — 認証・権限・制限"]
  server -->|"イベント"| session["session.ts — 順番・確認・履歴"]
  session --> tools["tools.ts — ツール"]
  tools --> commands["engine — 画面と同じ編集処理"]
  commands --> history["履歴・画面"]
  session -->|"mcp_reply"| server
```

| 場所 | 責務 |
| --- | --- |
| `src-tauri/src/mcp/settings.rs` | 接続するアプリ、トークンのハッシュ、権限の保存 |
| `src-tauri/src/mcp/server.rs` | HTTP、認証、権限の判定、件数と時間の制限。文書の中身は知らない |
| `src/editor/mcp/session.ts` | 1 件ずつの実行、確認ダイアログ、トランザクション、操作の記録 |
| `src/editor/mcp/tools.ts` | ツールの説明、入出力のスキーマ、処理 |

- 編集には画面の操作と同じ `engine` の関数と履歴を使います。AI 専用の編集処理はありません。
- ツールの定義は 1 か所にあり、起動時に Rust へ渡します。
- トランザクション中の変更は、同じ `mergeKey` で 1 つの履歴にまとまります。途中で利用者が編集した場合、履歴は分かれ、ロールバックは何も変えずに失敗します。

採用の理由は [ADR 0005](../adr/0005-mcp-server.md) にあります。
