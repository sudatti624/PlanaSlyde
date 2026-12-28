# 0002: WebGL2 を既定にする

状態: 採用(2026-12-28)

## 背景

PixiJS 8 は WebGL と WebGPU の両方に対応しています。公式ドキュメントは WebGL を推奨とし、WebGPU を experimental としています(<https://pixijs.com/8.x/guides/components/renderers>)。

## 決定

`preference: ["webgl"]` に固定します。配列で指定すると、ほかの方式へ自動で切り替わりません。環境によって見た目が変わることを防ぎます。

## 結果

- 独自シェーダーを書くときは、GLSL と WGSL の両方が必要になる点を考慮します。
- PixiJS が WebGPU を推奨に変えたら見直します。切り替え箇所は `SceneRenderer.create` だけです。
