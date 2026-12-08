import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runtimeConfig } from "@/lib/runtime-config";
import {
  isBillingConfigured,
  openRevenueCatCheckout,
  openRevenueCatPortal,
  preloadRevenueCat,
} from "@/platform/billing";
import {
  clearStoredPushDeviceId,
  deleteBrowserPushToken,
  getStoredPushDeviceId,
  isPushConfigured,
  listenForegroundPush,
  markPushDismissed,
  registerBrowserPush,
  wasPushDismissed,
} from "@/platform/push";

describe("platform billing and push helpers", () => {
  const originalKey = runtimeConfig.revenueCatPublicApiKey;
  const originalFirebase = runtimeConfig.firebase;

  beforeEach(() => {
    window.localStorage.clear();
    runtimeConfig.revenueCatPublicApiKey = undefined;
    runtimeConfig.firebase = undefined;
  });

  afterEach(() => {
    runtimeConfig.revenueCatPublicApiKey = originalKey;
    runtimeConfig.firebase = originalFirebase;
    vi.restoreAllMocks();
  });

  it("reports billing unconfigured and guards checkout/portal calls", async () => {
    expect(isBillingConfigured()).toBe(false);
    await expect(preloadRevenueCat()).resolves.toBeUndefined();
    await expect(openRevenueCatCheckout({ id: 1, email: "a@example.com" })).rejects.toThrow("未配置");
    await expect(openRevenueCatPortal({ id: 1 })).rejects.toThrow("未配置");
  });

  it("tracks push dismissal and stored device ids in localStorage", () => {
    expect(isPushConfigured()).toBe(false);
    expect(getStoredPushDeviceId()).toBeNull();
    expect(wasPushDismissed()).toBe(false);

    window.localStorage.setItem("allcallall.webPushDeviceId", "42");
    expect(getStoredPushDeviceId()).toBe(42);
    clearStoredPushDeviceId();
    expect(getStoredPushDeviceId()).toBeNull();

    markPushDismissed();
    expect(wasPushDismissed()).toBe(true);
  });

  it("no-ops push token deletion and foreground listeners when firebase is unconfigured", async () => {
    await expect(deleteBrowserPushToken()).resolves.toBeUndefined();
    const unsubscribe = await listenForegroundPush(() => {});
    expect(typeof unsubscribe).toBe("function");
    unsubscribe();
  });

  it("rejects browser push registration when notification permission is denied", async () => {
    const originalNotification = window.Notification;
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: "denied", requestPermission: vi.fn() },
    });
    try {
      await expect(registerBrowserPush()).rejects.toThrow("拒绝通知权限");
    } finally {
      Object.defineProperty(window, "Notification", {
        configurable: true,
        value: originalNotification,
      });
    }
  });
});
