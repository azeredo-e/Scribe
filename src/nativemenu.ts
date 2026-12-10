// The Mac menu bar: the same menus as the in-window bar, as a real menu at the top of the screen.
// Built from the command registry; enabled and checked states follow the app while it runs.
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCommand, isEnabled, runCommand, type Command } from "./commands";
import type { Menu as AppMenu, MenuEntry, MenuItem as AppMenuItem } from "./menubar";

type NativeItem = MenuItem | CheckMenuItem | PredefinedMenuItem | Submenu;

// The text-editing commands go to macOS's own items, which act on whatever has focus,
// the editor and every text field alike.
const NATIVE_EDIT: Record<string, "Undo" | "Redo" | "Cut" | "Copy" | "Paste" | "SelectAll"> = {
  "edit.undo": "Undo", "edit.redo": "Redo", "edit.cut": "Cut",
  "edit.copy": "Copy", "edit.paste": "Paste", "edit.selectAll": "SelectAll",
};

const KEY_NAME: Record<string, string> = {
  enter: "Enter", escape: "Escape", backspace: "Backspace", tab: "Tab", minus: "Minus", "=": "Equal",
  "/": "Slash", ",": "Comma", ".": "Period", "[": "BracketLeft", "]": "BracketRight", "\\": "Backslash",
  arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right",
};

/** "Mod-Shift-p" → "CmdOrCtrl+Shift+P" */
function accelerator(keys: string): string {
  const parts = keys.split("-");
  const key = parts.pop()!.toLowerCase();
  const mods = parts.map((p) => ({ mod: "CmdOrCtrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift" })[p.toLowerCase()] ?? p);
  return [...mods, KEY_NAME[key] ?? key.toUpperCase()].join("+");
}

/** Items whose enabled or checked state is kept in step with the app. */
const tracked: { command: Command; item: MenuItem | CheckMenuItem; enabled: boolean; checked?: boolean }[] = [];
/** Submenus whose contents change, rebuilt when their titles do. */
const dynamic: { submenu: Submenu; entries: () => MenuEntry[]; key: string }[] = [];

async function commandItem(id: string): Promise<NativeItem | null> {
  if (NATIVE_EDIT[id]) return PredefinedMenuItem.new({ item: NATIVE_EDIT[id] });
  const command = getCommand(id);
  if (!command) return null;
  const enabled = isEnabled(command);
  // A passive shortcut is handled by the focused editor; bound here it would be taken from it.
  const options = {
    text: command.title,
    enabled,
    accelerator: command.keys && !command.passive ? accelerator(command.keys) : undefined,
    action: () => { runCommand(id); },
  };
  if (command.checked) {
    const checked = command.checked();
    const item = await CheckMenuItem.new({ ...options, checked });
    tracked.push({ command, item, enabled, checked });
    return item;
  }
  const item = await MenuItem.new(options);
  tracked.push({ command, item, enabled });
  return item;
}

async function entryItem(entry: MenuEntry): Promise<NativeItem | null> {
  if (entry === "-") return PredefinedMenuItem.new({ item: "Separator" });
  if (typeof entry === "string") return commandItem(entry);
  if (typeof entry.submenu === "function") {
    const entries = entry.submenu;
    const submenu = await Submenu.new({ text: entry.title, items: await entryItems(entries()) });
    dynamic.push({ submenu, entries, key: entriesKey(entries()) });
    return submenu;
  }
  const item = entry as AppMenuItem;
  if (item.submenu) return Submenu.new({ text: item.title, items: await entryItems(item.submenu) });
  return MenuItem.new({ text: item.title, enabled: item.enabled ?? true, action: () => { item.run?.(); } });
}

async function entryItems(entries: MenuEntry[]): Promise<NativeItem[]> {
  const items = await Promise.all(entries.map(entryItem));
  return items.filter((i): i is NativeItem => !!i);
}

const entriesKey = (entries: MenuEntry[]) =>
  entries.map((e) => (typeof e === "string" ? e : e.title)).join("\n");

/** Bring enabled and checked marks, and changing submenus, in line with the app. */
async function refresh() {
  for (const t of tracked) {
    const enabled = isEnabled(t.command);
    if (enabled !== t.enabled) {
      t.enabled = enabled;
      await t.item.setEnabled(enabled);
    }
    const checked = t.command.checked?.();
    if (t.item instanceof CheckMenuItem && checked !== undefined && checked !== t.checked) {
      t.checked = checked;
      await t.item.setChecked(checked);
    }
  }
  for (const d of dynamic) {
    const entries = d.entries();
    const key = entriesKey(entries);
    if (key === d.key) continue;
    d.key = key;
    for (const old of await d.submenu.items()) await d.submenu.remove(old);
    await d.submenu.append(await entryItems(entries));
  }
}

/** Installs the menus as the app's menu bar, with the usual Scribe and Window menus around them. */
export async function installNativeMenu(menus: AppMenu[]) {
  const appMenu = await Submenu.new({
    text: "Scribe",
    items: await entryItems(["help.about", "help.updates", "-"]).then(async (items) => [
      ...items,
      await PredefinedMenuItem.new({ item: "Services" }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await PredefinedMenuItem.new({ item: "Hide" }),
      await PredefinedMenuItem.new({ item: "HideOthers" }),
      await PredefinedMenuItem.new({ item: "ShowAll" }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await PredefinedMenuItem.new({ item: "Quit" }),
    ]),
  });
  const own = await Promise.all(menus.map(async (m) => {
    // About and updates live in the Scribe menu on a Mac.
    const entries = m.title === "Help" ? m.entries.filter((e) => e !== "help.about" && e !== "help.updates") : m.entries;
    return Submenu.new({ text: m.title, items: await entryItems(entries) });
  }));
  const windowMenu = await Submenu.new({
    text: "Window",
    items: await Promise.all((["Minimize", "Maximize", "Fullscreen", "Separator", "BringAllToFront"] as const).map((item) => PredefinedMenuItem.new({ item }))),
  });
  const help = own.pop()!; // Help goes last, after Window, as on every Mac app
  await (await Menu.new({ items: [appMenu, ...own, windowMenu, help] })).setAsAppMenu();
  await windowMenu.setAsWindowsMenuForNSApp();
  await help.setAsHelpMenuForNSApp();

  // There is no "menu is opening" event, so keep the marks current on a short beat; only
  // the items that changed cost a call.
  let busy = false;
  window.setInterval(async () => {
    if (busy || document.hidden) return;
    busy = true;
    await refresh().catch(() => {});
    busy = false;
  }, 400);
}
