# PlanaSlyde

**シンプルに始めて、自由に描く。**
Simple to start. Free to create.

PlanaSlyde(プラナスライド)は、Windows 向けの無料のプレゼンテーション作成アプリです。広いキャンバスにスライドを並べ、線でつないで発表の流れを作れます。全体像から細部へズームしたり、聞き手の質問に合わせて補足資料へ進んだりできます。

> **開発初期段階(0.25.1)です。** 足りない機能や不具合があります。書き出したファイルを実物の PowerPoint で開くことや、実際の OBS での表示は、まだ確かめていません。詳しくは[機能と制約](docs/development-status.md)をご覧ください。
>
> インストーラーは公開の準備中です。今すぐ試すには、[ソースからビルド](#開発者向け情報)してください。

[はじめてのスライド](#はじめてのスライド) ・ [更新履歴](CHANGELOG.md)

![PlanaSlyde のスライド編集画面](docs/images/editor.png)

## はじめてのスライド

Windows 10 バージョン 1803 以降の 64 ビット版(x64)と WebView2 ランタイムが必要です。インストーラーは、公開後に [GitHub Releases](https://github.com/sudatti624/PlanaSlyde/releases) の「Assets」から入手できます。ファイル名が `_x64-setup.exe` で終わるものを選んで実行します。

> インストーラーにはコード署名がないため、実行すると Windows の警告が出ます。必ず上の GitHub Releases から入手したファイルを使ってください。

1. **テンプレートを選ぶ**　ホームの「新規作成」から、好みのテンプレートで始めます。白紙から作ることもできます。
2. **見出しを入れる**　スライドの空白をダブルクリックして文字を入力します。写真や図形をドラッグすると、ガイドに沿って位置をそろえられます。
3. **次のスライドをつなぐ**　「フロー」でスライドの右端にある丸をドラッグし、何もない場所で離します。新しいスライドが追加され、最初のスライドと線でつながります。

アカウント登録は不要です。オフラインで編集でき、作った資料は PC に `.plana` ファイルとして保存できます。

## 話の流れをデザインする

たとえば、企画提案の「概要」から「提案内容」へ進む線と、「調査データ」へ寄り道する線を引いておきます。「提案内容」への線を既定の経路にすると、普段は「次へ」でそのまま進み、質問が出たときだけ詳しいデータを見せられます。

切り替え効果に「カメラ移動」(Camera Fly)を選ぶと、キャンバス上の配置に沿って視点が移動します。発表者用の別ウィンドウには、ノート、次のスライド、経過時間を表示できます。

## 伝えたい順に動かす

見出しを一文字ずつ表示したり、説明に合わせて図を強調したり。プリセットで動きを選び、タイムラインで開始のタイミングや長さを調整できます。細かく作り込みたいときは、キーフレームで途中の動きも指定できます。

![アニメーションのタイミングを調整するタイムライン](docs/images/timeline.png)

## 資料を共有する

| 目的 | 形式・使い方 |
| --- | --- |
| 読み物として配る | 文字を検索・選択できる PDF |
| スライドを画像として使う | PNG |
| PowerPoint とやり取りする | PPTX の読み込み・書き出し。[変換時に変わる点](docs/pptx.md) |
| 動きや音声を動画で届ける | MP4・WebM。短い動きには音声なしの GIF も選べます。[動画の書き出し](docs/video.md) |
| ライブ配信に重ねる | [OBS のブラウザソース](docs/live.md)で背景を透過して表示 |

## AI アプリやプラグインで広げる

Claude Code などの AI アプリに、開いているスライドの確認や編集を頼めます([AI 連携の使い方](docs/mcp/overview.md)。初期設定ではオフ)。JavaScript の[プラグイン](docs/plugins/README.md)で、操作を増やすこともできます。

## 開発者向け情報

PlanaSlyde はオープンソースです。[開発への参加](CONTRIBUTING.md) ・ [機能と制約](docs/development-status.md)

<details>
<summary>ソースからのビルドとテスト</summary>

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

[製品の考え方](docs/product.md) ・ [アーキテクチャ](docs/architecture.md) ・ [デザインシステム](docs/design-system.md) ・ [ファイル形式](docs/file-format.md) ・ [ロードマップ](docs/roadmap.md)

</details>

## ライセンス

[GPL-3.0-only](LICENSE)。利用しているソフトウェアは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) に記載しています。
