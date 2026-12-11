import { useCallback, useSyncExternalStore } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { MOBILE_VIEWPORT_QUERY, subscribeMediaQuery } from "@/utils/mediaQuery";
import { isNodeViewMode, type NodeViewMode } from "@/utils/themeSettings";

// 视图选择是本机持久偏好：桌面与移动各存一份，关标签页、新开标签页、重启浏览器后都保留。
const DESKTOP_OVERRIDE_KEY = "cfsm-luminalite:node-view-mode:desktop";
const MOBILE_OVERRIDE_KEY = "cfsm-luminalite:node-view-mode:mobile";
export const MOBILE_VIEW_MODE_QUERY = MOBILE_VIEWPORT_QUERY;
// 快捷切换按钮的循环顺序：大卡 → 小卡 → 迷你 → 列表 → 大卡……
const VIEW_MODE_CYCLE: readonly NodeViewMode[] = ["large", "compact", "mini", "list"];
// 列表档天生不适合窄屏,仅桌面可用:移动端从循环里剔除,且默认值解析成 list 时兜底回 compact。
const MOBILE_VIEW_MODES: readonly NodeViewMode[] = ["large", "compact", "mini"];

export type ViewModeDevice = "desktop" | "mobile";

export function normalizeViewModeForDevice(
  mode: NodeViewMode,
  device: ViewModeDevice,
): NodeViewMode {
  return device === "mobile" && mode === "list" ? "compact" : mode;
}

export function getNextViewMode(mode: NodeViewMode, device: ViewModeDevice): NodeViewMode {
  const cycle = device === "mobile" ? MOBILE_VIEW_MODES : VIEW_MODE_CYCLE;
  const normalized = normalizeViewModeForDevice(mode, device);
  return cycle[(cycle.indexOf(normalized) + 1) % cycle.length] ?? cycle[0];
}

export function getViewModeStorageKey(device: ViewModeDevice): string {
  return device === "mobile" ? MOBILE_OVERRIDE_KEY : DESKTOP_OVERRIDE_KEY;
}

/** 本机保存的视图选择；null 表示没存过（或存储不可用），视图交给主题默认值决定。 */
export function readStoredViewMode(device: ViewModeDevice): NodeViewMode | null {
  try {
    const value = window.localStorage.getItem(getViewModeStorageKey(device));
    if (value == null) return null;
    // 未知旧值回退到小卡，并在下次切换时被正常覆盖。
    return isNodeViewMode(value) ? value : "compact";
  } catch {
    return null;
  }
}

/** 传 null 表示清掉本机值，重新跟随主题默认视图。 */
export function writeStoredViewMode(device: ViewModeDevice, value: NodeViewMode | null): void {
  try {
    const key = getViewModeStorageKey(device);
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // localStorage 不可用（隐私模式、配额用尽）时，只保留内存里的行为。
  }
}

interface ViewModeState {
  device: ViewModeDevice;
  override: NodeViewMode | null;
}

const listeners = new Set<() => void>();
let mediaQuery: MediaQueryList | null = null;
let subscribedMediaQuery: MediaQueryList | null = null;
let snapshot: ViewModeState = {
  device: "desktop",
  override: null,
};

function getMediaQuery() {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  mediaQuery ??= window.matchMedia(MOBILE_VIEWPORT_QUERY);
  return mediaQuery;
}

function getDevice(): ViewModeState["device"] {
  return getMediaQuery()?.matches ? "mobile" : "desktop";
}

function readSnapshot(): ViewModeState {
  const device = getDevice();
  return {
    device,
    override: readStoredViewMode(device),
  };
}

function refreshSnapshot() {
  const next = readSnapshot();
  if (snapshot.device !== next.device || snapshot.override !== next.override) {
    snapshot = next;
  }
  return snapshot;
}

let snapshotInitialized = false;

function getSnapshot(): ViewModeState {
  // useSyncExternalStore 每次 render 都会调 getSnapshot，所以它必须便宜且稳定。
  // 只读一次 storage/matchMedia 来初始化缓存；之后由 media/storage/setMode
  // 处理器保持 snapshot 新鲜。
  if (!snapshotInitialized) {
    snapshotInitialized = true;
    refreshSnapshot();
  }
  return snapshot;
}

function emit() {
  for (const listener of listeners) listener();
}

const handleMediaChange = () => {
  refreshSnapshot();
  emit();
};

let mediaUnsubscribe: (() => void) | null = null;

function ensureMediaSubscription() {
  const mq = getMediaQuery();
  if (!mq || subscribedMediaQuery === mq) return;
  clearMediaSubscription();
  subscribedMediaQuery = mq;
  mediaUnsubscribe = subscribeMediaQuery(mq, handleMediaChange);
}

function clearMediaSubscription() {
  mediaUnsubscribe?.();
  mediaUnsubscribe = null;
  subscribedMediaQuery = null;
}

// override 存 localStorage，storage 事件让所有打开的标签页实时跟随；写入失败时退回内存状态。
// 整个模块只注册一次(在第一个订阅者时),所有消费者共享同一份全局状态,否则 N 个组件会装
// N 个一样的 listener。
const handleStorage = (event: StorageEvent) => {
  if (event.key === DESKTOP_OVERRIDE_KEY || event.key === MOBILE_OVERRIDE_KEY) {
    refreshSnapshot();
    emit();
  }
};
let storageListenerAttached = false;

function ensureStorageSubscription() {
  if (storageListenerAttached || typeof window === "undefined") return;
  window.addEventListener("storage", handleStorage);
  storageListenerAttached = true;
}

function clearStorageSubscription() {
  if (!storageListenerAttached || typeof window === "undefined") return;
  window.removeEventListener("storage", handleStorage);
  storageListenerAttached = false;
}

function subscribe(listener: () => void) {
  const wasEmpty = listeners.size === 0;
  listeners.add(listener);
  if (wasEmpty) {
    ensureMediaSubscription();
    ensureStorageSubscription();
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearMediaSubscription();
      clearStorageSubscription();
    }
  };
}

export function useViewMode() {
  const themeSettings = useThemeSettings();
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const isMobile = state.device === "mobile";
  const defaultMode = isMobile
    ? themeSettings.mobileNodeViewMode
    : themeSettings.desktopNodeViewMode;
  const resolved = state.override ?? defaultMode;
  // 移动端若被解析成 list(默认值被强制写成 list 等极端情况),兜底回 compact —— 列表仅桌面可用。
  const mode = normalizeViewModeForDevice(resolved, state.device);
  const nextMode = getNextViewMode(mode, state.device);

  const setMode = useCallback(
    (next: NodeViewMode) => {
      // 选中当前主题默认值时，清掉本机 override 重新跟随默认值，而不是钉一个
      // 永远去不掉的 override（那样还会让未来的默认值变化无法生效）。
      writeStoredViewMode(state.device, next === defaultMode ? null : next);
      refreshSnapshot();
      emit();
    },
    [state.device, defaultMode],
  );

  const toggleMode = useCallback(() => {
    setMode(nextMode);
  }, [nextMode, setMode]);

  return {
    device: state.device,
    mode,
    nextMode,
    setMode,
    toggleMode,
  };
}

// 给用不了 hook 的场景做非响应式读取（如 class ErrorBoundary 的诊断）。返回
// device + 任意本机 override；不含主题默认值，因为解析它需要 themeSettings（一个
// hook），但 device + override 在常见情况下已能区分 compact 和 large。
export function readViewModeHint(): string {
  try {
    const { device, override } = readSnapshot();
    return override ? `${device}/${override}(override)` : `${device}/default`;
  } catch {
    return "unknown";
  }
}
