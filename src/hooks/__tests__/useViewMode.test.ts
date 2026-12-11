// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  getNextViewMode,
  getViewModeStorageKey,
  MOBILE_VIEW_MODE_QUERY,
  normalizeViewModeForDevice,
  readStoredViewMode,
  writeStoredViewMode,
} from "@/hooks/useViewMode";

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

    expect(getViewModeStorageKey("desktop")).toBe("cfsm-luminalite:node-view-mode:desktop");
    expect(window.localStorage.getItem("cfsm-luminalite:node-view-mode:desktop")).toBe("compact");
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

    expect(window.localStorage.getItem("cfsm-luminalite:node-view-mode:mobile")).toBeNull();
    expect(readStoredViewMode("mobile")).toBeNull();
  });

  it("falls back to the compact view for a retired value", () => {
    window.localStorage.setItem("cfsm-luminalite:node-view-mode:desktop", "retired-view");

    expect(readStoredViewMode("desktop")).toBe("compact");
  });
});
