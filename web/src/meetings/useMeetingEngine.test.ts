import { beforeEach, describe, expect, it } from "vitest";

import {
  MEETING_LOCK_TTL_MS,
  isMeetingLockActive,
  meetingLockKey,
  readMeetingLock,
  releaseMeetingLock,
  writeMeetingLock,
} from "@/meetings/useMeetingEngine";

describe("meeting tab lock TTL helpers", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("treats a freshly written lock as active within its TTL", () => {
    const now = 1_700_000_000_000;
    writeMeetingLock(window.localStorage, 42, "tab-a", now);

    expect(readMeetingLock(window.localStorage, 42)).toEqual({
      owner: "tab-a",
      updatedAt: now,
    });
    expect(isMeetingLockActive(window.localStorage, 42, now + 5_000)).toBe(true);
  });

  it("expires and removes a stale lock left behind by a crashed tab", () => {
    const now = 1_700_000_000_000;
    writeMeetingLock(window.localStorage, 42, "crashed-tab", now);

    expect(
      isMeetingLockActive(window.localStorage, 42, now + MEETING_LOCK_TTL_MS + 1),
    ).toBe(false);
    expect(window.localStorage.getItem(meetingLockKey(42))).toBeNull();
  });

  it("clears malformed or legacy plain-string lock values instead of wedging", () => {
    window.localStorage.setItem(meetingLockKey(7), "legacy-uuid-without-ttl");

    expect(isMeetingLockActive(window.localStorage, 7)).toBe(false);
    expect(window.localStorage.getItem(meetingLockKey(7))).toBeNull();
  });

  it("only releases the lock when called by the current owner", () => {
    const now = 1_700_000_000_000;
    writeMeetingLock(window.localStorage, 9, "owner-1", now);

    releaseMeetingLock(window.localStorage, 9, "owner-2");
    expect(readMeetingLock(window.localStorage, 9)?.owner).toBe("owner-1");

    releaseMeetingLock(window.localStorage, 9, "owner-1");
    expect(readMeetingLock(window.localStorage, 9)).toBeNull();
  });
});
