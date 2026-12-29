/* planaslyde-plugin
{
  "api": 1,
  "id": "contents",
  "name": "目次",
  "version": "1.0",
  "author": "PlanaSlyde",
  "description": "すべてのスライドの名前を並べた目次のスライドを作ります。",
  "permissions": ["read", "slides"],
  "commands": [{ "id": "make", "name": "目次を作る" }]
}
*/
async function run() {
  const { slides } = await plana.call("get_project");
  const lines = slides.map((slide, i) => `${i + 1}. ${slide.name}`);
  await plana.call("add_slides", {
    slides: [{
      name: "目次",
      objects: [
        { type: "text", text: "目次", x: 160, y: 120, width: 1600, style: { fontSize: 88, fontWeight: 700 } },
        { type: "text", text: lines.slice(0, 12).join("\n"), x: 160, y: 300, width: 1600, style: { fontSize: 40, lineHeight: 1.4 } },
      ],
    }],
  });
  return `${lines.length} 枚の目次を作りました。`;
}
