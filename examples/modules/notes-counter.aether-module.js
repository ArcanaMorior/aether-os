/* aether-module: {
  "id": "notes-counter",
  "name": "Notes counter",
  "tagline": "Counts the notes and lists the most recent",
  "version": "1.0.0",
  "capabilities": {
    "fsRead": ["/notes/**"]
  }
} */
/**
 * The smallest honest module: read-only, one surface, no kernel access beyond
 * the filesystem it declared. Install it from `modules` in the intent bar.
 */
export default {
  mount(ctx) {
    const root = document.createElement("div");
    root.className = "app notes-counter";

    const head = document.createElement("h2");
    head.textContent = "Notes";
    const count = document.createElement("p");
    const list = document.createElement("ul");

    const render = () => {
      const notes = ctx.kernel.fs
        .list("/notes")
        .filter((node) => node.kind === "file")
        .sort((a, b) => b.updatedAt - a.updatedAt);
      count.textContent = `${notes.length} note(s) in /notes`;
      list.replaceChildren(
        ...notes.slice(0, 12).map((note) => {
          const item = document.createElement("li");
          item.textContent = note.name;
          return item;
        }),
      );
    };

    root.append(head, count, list);
    ctx.root.append(root);
    ctx.setTitle("Notes counter");
    render();

    // The module can listen to its own surface; it has no access to the bus.
    const off = ctx.onParams(() => render());
    return () => {
      off();
      root.remove();
    };
  },
};
