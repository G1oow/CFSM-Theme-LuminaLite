// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeViewMode } from "@/utils/themeSettings";
import {
  getNextViewMode,
  getViewModeStorageKey,
  MOBILE_VIEW_MODE_QUERY,
  normalizeViewModeForDevice,
  readStoredViewMode,
  useViewMode,
  writeStoredViewMode,
} from "@/hooks/useViewMode";

const DESKTOP_KEY = "cfsm-luminalite:node-view-mode:desktop";
const MOBILE_KEY = "cfsm-luminalite:node-view-mode:mobile";

// useThemeSettings 会拉 /api/config，hook 层只关心「主题默认视图」，这里直接换成固定值。
const themeDefaults = vi.hoisted(() => ({
  desktopNodeViewMode: "large",
  mobileNodeViewMode: "compact",
}));

vi.mock("@/hooks/useThemeSettings", () => ({
  useThemeSettings: () => ({
    ...themeDefaults,
    isReady: true,
    isLoading: false,
    isError: false,
  }),
}));

describe("view mode device contracts", () => {
  it("switches to the mobile cycle at the inclusive 720px media boundary", () => {
    expect(MOBILE_VIEW_MODE_QUERY).toBe("(max-width: 720px)");
    expect(normalizeViewModeForDevice("list", "mobile")).toBe("compact");
    expect(normalizeViewModeForDevice("list", "desktop")).toBe("list");
  });

  it("cycles every desktop view in order", () => {
    expect(getNextViewMode("large", "desktop")).toBe("compact");
    expect(getNextViewMode("compact", "desktop")).toBe("mini");
    expect(getNextViewMode("mini", "desktop")).toBe("list");
    expect(getNextViewMode("list", "desktop")).toBe("large");
  });

  it("cycles mobile views without exposing the desktop-only list view", () => {
    expect(getNextViewMode("large", "mobile")).toBe("compact");
    expect(getNextViewMode("compact", "mobile")).toBe("mini");
    expect(getNextViewMode("mini", "mobile")).toBe("large");
    expect(getNextViewMode("list", "mobile")).toBe("mini");
  });
});

describe("view mode persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("keeps the chosen view in this browser instead of the tab session", () => {
    writeStoredViewMode("desktop", "compact");

    expect(getViewModeStorageKey("desktop")).toBe(DESKTOP_KEY);
    expect(window.localStorage.getItem(DESKTOP_KEY)).toBe("compact");
    expect(readStoredViewMode("desktop")).toBe("compact");
  });

  it("stores the desktop and mobile choices separately", () => {
    writeStoredViewMode("desktop", "list");

    expect(readStoredViewMode("desktop")).toBe("list");
    expect(readStoredViewMode("mobile")).toBeNull();
  });

  it("clears the stored choice when asked to follow the theme default again", () => {
    writeStoredViewMode("mobile", "mini");
    writeStoredViewMode("mobile", null);

    expect(window.localStorage.getItem(MOBILE_KEY)).toBeNull();
    expect(readStoredViewMode("mobile")).toBeNull();
  });

  it("falls back to the compact view for a retired value", () => {
    window.localStorage.setItem(DESKTOP_KEY, "retired-view");

    expect(readStoredViewMode("desktop")).toBe("compact");
  });
});

interface HookSnapshot {
  device: "desktop" | "mobile";
  mode: NodeViewMode;
  nextMode: NodeViewMode;
  setMode: (next: NodeViewMode) => void;
  toggleMode: () => void;
}

// jsdom 没有 matchMedia；换成可手动翻转的替身，让 hook 能在桌面 / 移动之间切换。
let mediaMatches = false;
const mediaListeners = new Set<() => void>();

function setMediaMatches(next: boolean) {
  mediaMatches = next;
  for (const listener of [...mediaListeners]) listener();
}

Object.defineProperty(window, "matchMedia", {
  configurable: true,
  writable: true,
  value: () => ({
    get matches() {
      return mediaMatches;
    },
    media: MOBILE_VIEW_MODE_QUERY,
    onchange: null,
    addEventListener: (_type: string, handler: () => void) => mediaListeners.add(handler),
    removeEventListener: (_type: string, handler: () => void) => mediaListeners.delete(handler),
    addListener: (handler: () => void) => mediaListeners.add(handler),
    removeListener: (handler: () => void) => mediaListeners.delete(handler),
    dispatchEvent: () => false,
  }),
});

describe("useViewMode", () => {
  let latest: HookSnapshot | null = null;
  let container: HTMLDivElement;
  let root: Root;

  function Probe() {
    latest = useViewMode();
    return null;
  }

  // useViewMode 的 snapshot 是模块级缓存，跨用例复用时可能带着上一条用例的值；
  // 派发 storage 事件让它按当前 localStorage 重新读一次。
  function syncFromStorage() {
    act(() => {
      for (const key of [DESKTOP_KEY, MOBILE_KEY]) {
        window.dispatchEvent(new StorageEvent("storage", { key }));
      }
    });
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    mediaMatches = false;
    latest = null;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(createElement(Probe));
    });
    syncFromStorage();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    mediaMatches = false;
  });

  it("persists the chosen view and clears it when back on the theme default", () => {
    expect(latest?.mode).toBe("large");

    act(() => latest?.setMode("compact"));
    expect(window.localStorage.getItem(DESKTOP_KEY)).toBe("compact");
    expect(latest?.mode).toBe("compact");

    // 切回主题默认值时清键，继续跟随站点预设。
    act(() => latest?.setMode("large"));
    expect(window.localStorage.getItem(DESKTOP_KEY)).toBeNull();
    expect(latest?.mode).toBe("large");
  });

  it("stores every step the toolbar button cycles through", () => {
    act(() => latest?.toggleMode());
    expect(latest?.mode).toBe("compact");
    expect(window.localStorage.getItem(DESKTOP_KEY)).toBe("compact");

    act(() => latest?.toggleMode());
    expect(latest?.mode).toBe("mini");
    expect(window.localStorage.getItem(DESKTOP_KEY)).toBe("mini");
  });

  it("follows a change made in another tab through the storage event", () => {
    act(() => latest?.setMode("list"));
    expect(latest?.mode).toBe("list");

    // 另一个标签页改了值：本页不重新挂载，只收到 storage 事件。
    act(() => {
      window.localStorage.setItem(DESKTOP_KEY, "mini");
      window.dispatchEvent(new StorageEvent("storage", { key: DESKTOP_KEY }));
    });

    expect(latest?.mode).toBe("mini");
  });

  it("keeps a separate mobile choice and never resolves to the list view", () => {
    act(() => setMediaMatches(true));
    expect(latest?.device).toBe("mobile");
    expect(latest?.mode).toBe("compact");

    act(() => latest?.setMode("mini"));
    expect(window.localStorage.getItem(MOBILE_KEY)).toBe("mini");
    expect(window.localStorage.getItem(DESKTOP_KEY)).toBeNull();
    expect(latest?.mode).toBe("mini");

    // 列表档仅桌面可用，移动端兜底回小卡。
    act(() => latest?.setMode("list"));
    expect(latest?.mode).toBe("compact");
  });
});
