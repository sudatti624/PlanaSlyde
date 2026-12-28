# 使い方の例

プレゼンテーションを開いて、AI アプリに次のように頼みます。

- 「今開いているプレゼンを見て、読みにくいところを直して」
- 「この README をもとに、5 枚の発表資料を作って。1 枚ごとにプレビューを確認して」
- 「3 枚目を質疑用と時間がないとき用に分岐させて」
- 「切り替え効果をすべてフェードにして、0.5 秒にして」

## 典型的な流れ

1. `get_project` で構成を知る
2. `transaction`(`begin`)で変更をまとめる
3. `add_slides` で、スライドとオブジェクトを一度に作る
4. `get_slide_preview` と `check_slides` で確認し、`update_objects` で直す
5. `transaction`(`commit`)で確定する。利用者は 1 回の「元に戻す」で全部を取り消せる

## 呼び出しの例

```json
{
  "name": "add_slides",
  "arguments": {
    "slides": [{
      "name": "はじめに",
      "background": "#EDE8FB",
      "objects": [
        { "type": "shape", "shape": "rectangle", "x": 140, "y": 300, "width": 16, "height": 300, "fill": "#8068F5" },
        { "type": "text", "text": "AI と一緒につくる", "x": 200, "y": 290, "width": 1500, "style": { "fontSize": 112, "fontWeight": 700 } }
      ]
    }]
  }
}
```

座標はスライドの左上からのピクセルです。テキストの高さは内容から決まります。
