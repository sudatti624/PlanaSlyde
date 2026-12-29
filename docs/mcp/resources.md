# 情報の取得

PlanaSlyde は、情報を**読み取り用のツール**で提供します。Resources を AI が自分から読めるかどうかは、アプリによって違うためです。同じ内容は MCP の Resources としても読めます。権限と回数の制限はツールと同じです。

巨大な文書をまとめて送らないように、段階に分けています。

| 知りたいこと | ツール | Resource |
| --- | --- | --- |
| 全体の構成、選択中のもの | `get_project` | `planaslyde://project` |
| 1 枚の中身 | `get_slide` | `planaslyde://slides/{slideId}` |
| 見た目 | `get_slide_preview`(幅 64〜1920 px、PNG / WebP) | — |
| 接続と切り替え効果 | `get_flow` | `planaslyde://flow` |
| フロー全体の見た目 | `get_flow_preview` | — |
| 使っている色、フォント、選べる動き | `get_design` | `planaslyde://design` |
| 問題点 | `check_slides` | `planaslyde://checks` |

結果に含まれる `revision` は、文書の版です。変更するときに `ifRevision` として渡すと、その後に利用者などが編集していた場合は変更せずに失敗します。
