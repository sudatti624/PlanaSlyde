# 公開の手順

## 2 種類の署名

| 種類 | 目的 | 費用 |
| --- | --- | --- |
| 更新の署名(minisign) | アプリが、本物の更新だけを受け入れるため。必須 | なし |
| コード署名(Authenticode) | Windows の「発行元不明」の警告を減らすため。任意 | 有料の証明書かサービスが必要 |

現在はどちらも未設定です。更新の公開鍵がないビルドは、更新の画面を表示しません。

## 初回だけ: 更新の鍵を作る

```sh
pnpm tauri signer generate -w <リポジトリの外の場所>/planaslyde.key
```

1. 表示された**公開鍵**を `src-tauri/tauri.conf.json` の `plugins.updater.pubkey` に入れます。
2. **秘密鍵**とパスワードを、GitHub の Actions secrets に `TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` として登録します。
3. 秘密鍵の控えを安全な場所に保管します。**なくすと、公開済みのアプリへ更新を届けられなくなります。** リポジトリには入れないでください。

## 毎回

1. `CHANGELOG.md` に新しい版の項目を書き、版の番号をそろえます(`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`)。
2. `pnpm check`、`pnpm test:e2e`、`pnpm app:build`、`pnpm test:desktop`、`src-tauri` で `cargo clippy --all-targets` と `cargo test`。
3. タグ(`v1.0.0` の形)を付けて push します。
4. GitHub の Actions で「Release」をタグ名を指定して実行します。インストーラー、SHA-256、`latest.json` の付いた**下書き**ができます。
5. 下書きのインストーラーを実際に入れて確認し、公開します。公開した時点で、使用中のアプリが更新を見つけられるようになります。

手元で作るときは、秘密鍵を環境変数に入れて `pnpm app:release`、続けて `node scripts/release-files.mjs` を実行します。

## 更新のしくみ

アプリは `https://github.com/sudatti624/PlanaSlyde/releases/latest/download/latest.json` を読みます。読むのは、利用者が「更新を確認」を押したときと、「起動時に確認する」を有効にしたときだけです(初期状態は無効)。接続先の GitHub には、通信に必要な情報(IP アドレスなど)が伝わります。署名が合わないファイルは入れません。

## コード署名を加えるとき

証明書を用意したら、`src-tauri/tauri.release.conf.json` の `bundle.windows` に `signCommand`(または `certificateThumbprint`)を設定します。
