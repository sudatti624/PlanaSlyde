# PlanaSlyde

**Simple to start. Free to create.** — シンプルに始めて、自由に描く。

PlanaSlyde(プラナスライド)は、Windows 向けのオープンソースのプレゼンテーション作成アプリです。無料で、アカウントは不要です。作ったものはすべて手元のファイル(`.plana`)に保存されます。

> **開発初期段階(0.25.0)です。** スライドの編集、保存、発表、PowerPoint ファイルの読み込みと書き出し、動画の書き出しができますが、足りない機能や不具合があります。できることの一覧は [docs/development-status.md](docs/development-status.md) にあります。

![編集画面](docs/images/editor.png)

![動きのタイムライン](docs/images/timeline.png)

## いまできること

- テキスト、図形、画像の配置と、移動・回転・リサイズ・整列・スマートガイド
- 単色・グラデーションの塗り、線、角丸、不透明度、影、ぼかし、描画モード
- 画像(SVG を含む)と動画の切り抜き
- ペン、フリーハンド、点の編集、アイコン(Lucide)
- 自動レイアウト、部品、マスター
- 日本語入力(IME)と禁則処理を備えたテキスト編集、段のある箇条書き、一部の文字だけの太字・斜体・下線・色
- 表の作成。セルの結合、見出し、Excel などからの貼り付け
- グラフ 6 種(縦棒、横棒、折れ線、面、円、ドーナツ)
- 動画、音声、GIF の配置と、発表中の再生
- スライドの追加・複製・並べ替え・削除、レイヤーの管理、グループ化
- Slide Flow: 広いキャンバスでスライドをつなぎ、分岐や発表の順番を作成
- 全画面での発表と、スライド間を飛び回る Camera Fly、フェード、スライド、ワイプ、ズーム
- 発表者ツール: 別のウィンドウにノート、次のスライド、経過時間を表示
- PDF(図形と文字は拡大してもぼやけず、文字の検索と選択も可能)と PNG の書き出し
- リンクとボタン、コマンドパレット、変更できるショートカットキー、以前の版の保存
- 動画(MP4 / WebM / GIF)の書き出し。動き、切り替え、音声を含む([使い方](docs/video.md))
- PowerPoint ファイル(`.pptx`)の読み込みと書き出し([変わる点](docs/pptx.md))
- OBS 連携: 発表をブラウザソースに表示。背景の透過、Stream Deck などからの操作([使い方](docs/live.md)。初期状態は無効)
- 動き: 出現・強調・退場のプリセット、文字ごとの動き、モーフィング、キーフレーム、タイムライン
- AI 連携: Claude Code などの AI アプリから編集できる MCP サーバーを内蔵([使い方](docs/mcp/overview.md)。初期状態は無効)
- プラグイン: 隔離された環境で動く操作の追加([作り方](docs/plugins/README.md))
- 元に戻す・やり直す、`.plana` ファイルへの保存と読み込み
- ライト / ダークテーマ、日本語 / 英語の表示

## 開発を始める

必要なもの:

- Windows 10 1803 以降(WebView2 ランタイムを含む)
- [Rust](https://rustup.rs/) 1.94 以降(MSVC ツールチェーン)
- Visual Studio Build Tools の「C++ によるデスクトップ開発」
- Node.js 22.13 以降、pnpm 10

```sh
pnpm install
pnpm app:dev      # デスクトップアプリを開発モードで起動
pnpm app:build    # リリースビルドとインストーラーを作成
```

`pnpm dev` を使うと、UI だけをブラウザー(http://localhost:1420)で確認できます。ブラウザーではファイルの保存と読み込みは使えません。

| コマンド | 内容 |
| --- | --- |
| `pnpm check` | 型チェック、Lint、単体テスト、フロントエンドのビルド |
| `pnpm test:e2e` | UI テスト(Microsoft Edge を使用) |
| `pnpm test:desktop` | リリースビルドを使った実機テスト(先に `pnpm app:build`) |
| `cargo test`(`src-tauri` 内) | バックエンドのテスト |
| `pnpm notices` | `THIRD_PARTY_NOTICES.md` の更新 |

`node_modules` 内のファイルを読めないというエラーが出る場合は、[docs/testing.md](docs/testing.md#トラブルシューティング) を参照してください。

## ドキュメント

[製品の考え方](docs/product.md) ・ [要件](docs/requirements.md) ・ [アーキテクチャ](docs/architecture.md) ・ [デザインシステム](docs/design-system.md) ・ [ファイル形式](docs/file-format.md) ・ [ロードマップ](docs/roadmap.md)

ソースコード: <https://github.com/sudatti624/PlanaSlyde>

開発への参加方法は [CONTRIBUTING.md](CONTRIBUTING.md) にあります。

## ライセンス

[GPL-3.0-only](LICENSE)。利用しているソフトウェアは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) に記載しています。
