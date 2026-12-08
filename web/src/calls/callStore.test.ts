import { beforeEach, describe, expect, it } from "vitest";

import { useCallStore } from "@/calls/callStore";

describe("useCallStore", () => {
  beforeEach(() => {
    useCallStore.getState().reset();
  });

  it("starts in idle state with cleared media and peer info", () => {
    const state = useCallStore.getState();
    expect(state.status).toBe("idle");
    expect(state.callId).toBe("");
    expect(state.peerEmail).toBe("");
    expect(state.muted).toBe(false);
    expect(state.cameraEnabled).toBe(false);
    expect(state.error).toBe("");
  });

  it("patches partial updates and resets cleanly", () => {
    useCallStore.getState().patch({
      status: "connected",
      callId: "call-42",
      peerEmail: "peer@example.com",
      muted: true,
      cameraEnabled: true,
      error: "minor warning",
    });

    expect(useCallStore.getState()).toMatchObject({
      status: "connected",
      callId: "call-42",
      peerEmail: "peer@example.com",
      muted: true,
      cameraEnabled: true,
      error: "minor warning",
    });

    useCallStore.getState().reset();
    expect(useCallStore.getState()).toMatchObject({
      status: "idle",
      callId: "",
      peerEmail: "",
      muted: false,
      cameraEnabled: false,
      error: "",
    });
  });
});
