// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow addition: where the studio's dialogs, menus and tooltips render. The studio is dark
// whatever TaskFlow's theme is, so its portals go into a `.dark` element instead of <body>.
let root: HTMLElement | null = null;

export function portalRoot(): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  if (!root?.isConnected) {
    root = document.createElement("div");
    root.className = "dark m2s-portal";
    document.body.appendChild(root);
  }
  return root;
}
