# 0001: 技術スタック

状態: 採用(2026-12-28)

## 決定

Tauri 2 / Rust、React 19、TypeScript 6.0、Vite 8、Tailwind CSS 4、Radix UI(shadcn/ui 方式)、Zustand 5、PixiJS 8、zod 4、Vitest 5、Playwright、pnpm。

2026-12-28 時点の公開情報で、安定版の有無、相互の対応範囲、ライセンス、更新状況を確認しました。

## 当初の候補から変えた点

| 点 | 理由 |
| --- | --- |
| TypeScript は 7 ではなく 6.0 系 | typescript-eslint 8.77 の対応範囲が `<6.1.0`。対応し次第 7 へ上げる |
| Tauri は 2 系に固定 | crates.io の最新は 3.0 のアルファ版。`Cargo.toml` で 2 系を指定している |
| shadcn/ui の CLI を使わず、同じ方式で部品を書く | 独自デザインのため、生成物のほとんどを書き直すことになる |
| zod を追加 | 信頼できないファイルの検証と型定義を 1 か所にまとめるため |
| UI テストは同梱ブラウザーではなく Microsoft Edge を使う | WebView2 と同じエンジンで、追加のダウンロードが不要 |
| FFmpeg は未導入 | 使う機能がまだない。配布条件は licensing.md |
