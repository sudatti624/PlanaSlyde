# アーキテクチャ

```mermaid
flowchart TB
  ui["ui — React"] --> editor["editor — ストア・操作・ポインター制御"]
  editor --> renderer["renderer — PixiJS"]
  editor --> platform["platform — OS との境界"]
  renderer --> engine["engine — 純粋な TypeScript"]
  editor --> engine
  platform -->|"Tauri IPC"| backend["src-tauri — Rust"]
```

## 層と責務

| 場所 | 責務 | 使わないもの |
| --- | --- | --- |
| `src/engine` | 文書モデル、検証、座標変換、当たり判定、スナップ、行分割、Flow、履歴、直列化 | React、PixiJS、DOM 操作 |
| `src/renderer` | GPU 描画、テクスチャ、テキストの計測とラスタライズ、選択枠 | React、ストア |
| `src/editor` | 状態の保持、利用者の操作、ジェスチャー、ショートカット、保存の流れ | React |
| `src/platform` | ファイルとウィンドウの操作。Tauri 版とブラウザー版 | — |
| `src/ui` | 画面 | PixiJS、Tauri API の直接利用 |
| `src-tauri` | ダイアログ、アクセス許可、ZIP コンテナ、アトミック保存、クラッシュ復旧、最近使った項目、[MCP サーバー](mcp/architecture.md) | 文書の中身の解釈 |

依存の向きは `eslint.config.js` で検査しています。

## データの流れ

文書(`PlanaDocument`)は不変データです。変更は `src/engine/commands.ts` の純粋関数が新しい文書を返し、変わらない部分は参照を共有します。

1. ポインター操作は `CanvasController` が受け取り、`gestures.ts` のジェスチャーを作ります。
2. ドラッグ中は `previewChange` が仮の文書を置きます。履歴には入りません。
3. 指を離すと `commitPreview` が 1 つの履歴として確定します。Escape で破棄します。
4. ストアの変化を `CanvasController` が購読し、`SceneRenderer` に渡します。React は経由しません。
5. `SceneRenderer` は次のフレームで 1 回だけ描画します。変化がなければ描画しません。

React は文書の必要な部分だけを購読して、パネルを描画します。フレームごとの処理は React の外にあります。

## アニメーション

`engine/animation.ts` が時刻から表示用の差分を求め、`SlideView.pose` が重ねます。編集画面では `editor/animationPreview.ts`、発表では `editor/player.ts` が時刻を進めます([animation-engine.md](animation-engine.md))。

## 自動レイアウト、部品、マスター

- 自動レイアウトはグループに付く設定です(`src/engine/stack.ts`)。`updateSlide` が、変更の前後を比べて並べ直します。編集、AI、貼り付けのどこから変えても結果は同じです。
- 部品を置くと、普通のオブジェクトのグループになります(`src/engine/components.ts`)。それぞれが、部品のどれに当たるかを `part` に持ちます。反映するときは、古い部品と違うところ(その場で変えた文字など)を残します。描画や書き出しは部品を知りません。
- マスターは、一覧にも再生にも出ないスライドです(`src/engine/masters.ts`)。編集のしかたはスライドと同じです。見せる側は `composeDocument` か `composeSlide` で重ねたものを使います。編集する側は、重ねる前のものを使います。

## 書き出しと発表者ツール

`editor/export.ts` がスライドを 1 枚ずつ描き、`engine/pdf.ts` が PDF に組み立てます。1 ページごとにファイルへ書くため、枚数が増えてもメモリに溜めません。図形、文字、表、グラフは輪郭として、写真、影、効果は画像として、重なりの順に入れます([rendering-engine.md](rendering-engine.md#pdf))。その上に見えない文字を重ねて、検索と選択を可能にしています。

OBS 向けのページも同じ `index.html` を `?live` 付きで開き、`src/live.ts` だけを読み込みます([live.md](live.md))。

発表者ツールは同じ `index.html` を `?presenter=<id>` 付きで開き、別の入口(`src/presenter.tsx`)だけを読み込みます。文書は渡さず、`editor/presenterLink.ts` が必要な文字と画像を送ります。

## 履歴

文書のスナップショットを最大 200 件保持します。構造を共有するため、1 件ごとの負担は変更箇所の分だけです。スライダーのような連続入力は、同じ `mergeKey` を持つ間は 1 件にまとまります。

## バックエンドとの通信

文書は「長さ + JSON の見出し + バイト列」の 1 つのバイナリとして送ります(`src/platform/frame.ts` と `container.rs`)。大きな画像を JSON や Base64 に変換しないためです。

パスはフロントエンドから自由に指定できません。詳しくは [security.md](security.md) を参照してください。

## 今後の拡張点

- **描画の再利用**: `SlideView` は編集用の表示(選択枠、グリッド)を含みません。発表画面と書き出しもこれを使います。
- **WebGPU**: `SceneRenderer.create` の `preference` を変えるだけで試せます。
