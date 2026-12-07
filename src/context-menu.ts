// Small dependency-free context menu with a native macOS feel. It is mounted
// on <body> so the notes dropdown / tab strip can overflow freely.

export interface ContextMenuItem {
  label: string;
  danger?: boolean;
  separator?: boolean;
  action: () => void | Promise<void>;
}

let activeMenu: HTMLElement | null = null;
let cleanup: (() => void) | null = null;

export function closeContextMenu(): void {
  if (cleanup) {
    cleanup();
    cleanup = null;
  }
  activeMenu?.remove();
  activeMenu = null;
}

export function showContextMenu(
  clientX: number,
  clientY: number,
  items: ContextMenuItem[],
): HTMLElement {
  closeContextMenu();

  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");

  for (const item of items) {
    if (item.separator) {
      const rule = document.createElement("div");
      rule.className = "context-menu-separator";
      menu.append(rule);
      continue;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = `context-menu-item${item.danger ? " danger" : ""}`;
    button.setAttribute("role", "menuitem");
    button.textContent = item.label;
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu();
      void item.action();
    });
    menu.append(button);
  }

  menu.style.left = `${Math.round(clientX)}px`;
  menu.style.top = `${Math.round(clientY)}px`;
  document.body.append(menu);
  activeMenu = menu;

  const rect = menu.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(clientX, window.innerWidth - rect.width - margin);
  const top = Math.min(clientY, window.innerHeight - rect.height - margin);
  menu.style.left = `${Math.max(margin, Math.round(left))}px`;
  menu.style.top = `${Math.max(margin, Math.round(top))}px`;

  const onPointerDown = (event: PointerEvent): void => {
    if (!menu.contains(event.target as Node)) closeContextMenu();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu();
    }
  };
  const onDismiss = (): void => closeContextMenu();

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("blur", onDismiss);
  window.addEventListener("resize", onDismiss);

  cleanup = () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", onDismiss);
    window.removeEventListener("resize", onDismiss);
  };

  return menu;
}
