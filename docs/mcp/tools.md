# ツールの一覧

説明は AI アプリに渡しているものと同じです。入力と出力の正確なスキーマは、接続したアプリの `tools/list` で取得できます。

| ツール | 権限 | 説明 |
| --- | --- | --- |
| `get_project` | 読み取り | Overview of the open presentation: size, slides in list order, what the user has selected. Call this first. |
| `get_slide` | 読み取り | All objects of one slide with position, text and style, the speaker notes, and its animations in playback order. Later objects lie on top. groups lists the ids of the groups an object is in, the outermost first. d is the outline of a path as SVG path data, from the top left corner of the object. Objects of the master are listed on the master (masterId), not here. stacks are groups with automatic layout. part tells the component an object belongs to. |
| `get_slide_preview` | プレビュー | A picture of the slide exactly as it is presented. Use it to judge the design after editing. |
| `get_design` | 読み取り | The colors, fonts and font sizes that the presentation uses, the most frequent first, so that new slides match the others. Also the installed fonts, and the names of all animation presets and transitions. |
| `check_slides` | 読み取り | Finds text that leaves the slide, overlapping texts, weak contrast, tiny text, unreachable slides and endless loops. Checks everything when slideIds is missing. |
| `create_project` | 新規作成と保存 | Closes the open presentation and starts an empty one with a single slide. Refused while there are unsaved changes. |
| `save_project` | 新規作成と保存 | Overwrites the file the presentation was opened from. A new presentation has to be saved by the user once. |
| `add_slides` | スライド | Adds slides with their objects, in order, after the given slide or at the end. They are also inserted into the playback flow. Returns the slide ids. |
| `update_slide` | スライド | Changes the name, the background, its pattern (none, dots or grid), the speaker notes or the position in the slide list (index from 0). The audience never sees the notes. |
| `duplicate_slide` | スライド | Copies a slide and puts the copy after it. |
| `delete_slides` | スライドの削除 | Deletes slides and reconnects the flow around them. At least one slide has to remain. |
| `add_objects` | オブジェクト | Adds texts, shapes, free paths, icons, tables and charts on top of a slide, in order. Returns the object ids. |
| `find_icons` | 読み取り | Searches the built-in icons by English or Japanese words, for example "rocket" or "電話". Returns names for add_objects. |
| `add_image` | 画像の追加 | Adds a PNG, JPEG, WebP, GIF or SVG picture given as base64. Pictures with several frames move during the presentation. Video and audio can only be added by the user. Without height, the proportions are kept. |
| `update_objects` | オブジェクト | Changes objects of one slide. Only the given properties change; style is merged. For tables, cells changes single cells, and style without cells applies to all of them; use edit_table for rows, columns and merging. For charts, categories and series replace the old ones. playback says how a video or audio object is played. |
| `edit_table` | オブジェクト | Changes the structure of a table. insert adds count empty rows or columns before index (index = their number adds at the end). delete removes count of them from index on. merge makes one cell of a range and joins the texts, split undoes it; both use row, column, rowSpan and colSpan. Everything counts from 0. Returns the new size. |
| `arrange_objects` | オブジェクト | Aligns objects to each other (a single one to the slide), spaces three or more evenly, changes the stacking order, or combines them into a group that the user moves as one. Complete groups are arranged as one object. |
| `set_auto_layout` | オブジェクト | Lines up the members of a group in a row or column and keeps them lined up when they change, grow or go. The objects have to be one whole group, or become one. With backdrop, the lowest member lies behind the others and is always as large as they need plus padding, like a card or a button. direction none turns it off. |
| `create_component` | オブジェクト | Makes a component of one object or one whole group. The objects become its first use. Returns the component id. |
| `add_component` | オブジェクト | Puts a component on a slide with its middle at x and y. Change its texts afterwards with update_objects. Returns the ids of its objects. |
| `update_component` | オブジェクト | Makes one use of a component, as it is now, the new look of the component. All other uses follow, but keep the texts and styles that were changed on them. objectIds is any object of that use. |
| `create_master` | スライド | Creates a master: objects and a background that many slides share. Its objects lie below those of the slides. Add and change them like on any slide, with the returned id as slideId. In its texts, {page}, {pages} and {title} are filled in for each slide. Use set_master to use it. |
| `set_master` | スライド | Chooses the master of slides, or of all when slideIds is missing. masterId null means none. background tells whether the slides also show the background of the master. |
| `delete_master` | スライドの削除 | Deletes a master. The slides that used it keep their own objects. |
| `delete_objects` | オブジェクトの削除 | Deletes objects of one slide. |
| `set_animations` | オブジェクト | Animates objects of one slide, in playback order. replace removes the existing animations first, append adds to them. kind in: appear fade move fly zoom wipe spin blur draw; out: the same; emphasis: pulse shake wiggle flash float turn grow travel tint. draw traces the outline of shapes and paths. tint changes to color. unit line, word or letter lets the parts of a text move one after the other; duration is the time for all of them and stagger the offset. trigger click waits for the presenter, with starts together with the previous one, after follows it. Leave options out to get good defaults. Use few animations, and only where they help to follow the talk. |
| `get_flow` | 読み取り | Positions of the slides on the flow canvas and the connections between them, with their transitions. Playback follows the default connections from the start slide. |
| `get_flow_preview` | プレビュー | A picture of the flow canvas: all slides in their places, numbered as in the slide list, with their connections. Default connections are drawn solid, others dashed. The start slide has a thick border. |
| `export_presentation` | 書き出し | Exports the presentation. The user chooses the place in a dialog, so this returns at once. Call it with action status to learn how far it is. Only one export runs at a time. |
| `update_flow` | フロー | Sets the start slide, the background seen while the camera moves, or positions of slides. With arrange, all slides are laid out automatically. Slides far apart make longer camera flights. |
| `connect_slides` | フロー | Connects slides for playback. Several connections from one slide are branches the presenter can choose from; one of them is the default. Existing connections are updated. allowLoop marks an intended loop. |
| `disconnect_slides` | フロー | Removes connections. The slides stay. |
| `set_transitions` | フロー | Changes the transition of connections, or of all when connectionIds is missing. camera flies across the canvas (lift: how far it pulls back, tilt: roll in degrees), push and wipe use direction. morph moves what is on both slides (same text, or same name and type) from one place to the other. Duration in milliseconds, easing as cubic Bezier control points. |
| `history` | オブジェクト | Undoes or redoes the last change, but only if it was made by an AI application. Changes of the user are never touched. |
| `transaction` | オブジェクト | begin groups the following changes into one undo step, commit ends the group, rollback undoes it. Changes stay visible to the user while the transaction runs. |

## 共通の決まり

- 失敗したときは `isError` と、理由と次にすべきことを書いた文章を返します。失敗した呼び出しは文書を変えません。
- 変更のツールは、文書の版(`revision`)を返します。
- トランザクションの外では、1 回の呼び出しが 1 回の「元に戻す」になります。
