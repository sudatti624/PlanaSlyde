# アニメーションエンジン(設計)

**未実装です。** Phase 3 で実装する内容の設計です。

## 確定している原則

- 状態は時刻の関数にします。`evaluate(文書, タイムライン, 時刻) → 表示用の値`。フレームレートに依存せず、任意の時刻を再現できます。
- 評価は `engine` の純粋関数とし、発表、スクラブ、動画の書き出しで共用します。
- 元の文書は書き換えません。描画時に値を上書きします。

## 仮定(試作で検証する)

```ts
interface Track { nodeId: string; property: PropertyPath; keyframes: Keyframe[] }
interface Keyframe { time: number; value: AnimatableValue; easing: Easing }
interface Clip { trigger: Trigger; delay: number; duration: number; tracks: Track[]; preset?: PresetReference }
```

- 時刻はミリ秒の整数で持ちます。
- バネは積分せず、解析解で求めます。途中の時刻から始めても結果が変わらないようにするためです。
- プリセットは「種類とパラメーター」を保ったままキーフレームを生成します。利用者がキーフレームを直接編集した時点で展開して切り離します。
- 角度は最短経路ではなく値のまま補間します。1 回転以上の動きを表せるようにするためです。

## 未決定

- 文字単位のアニメーションの描画方法(文字ごとのテクスチャか、SDF フォントか)
- 条件分岐を含むトリガーの表現
- モーフィングでオブジェクトを対応づける規則
