import axios, { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";

import {
  configureTokenRefresh,
  createApiClient,
  createUnauthenticatedApiClient,
  setAccessToken
} from "../client";

const make401Error = (config: InternalAxiosRequestConfig) =>
  new AxiosError("Unauthorized", "ERR_BAD_REQUEST", config, undefined, {
    status: 401,
    statusText: "Unauthorized",
    headers: {},
    config,
    data: { error: "unauthorized" }
  });

describe("mobile api client 401 refresh interceptor", () => {
  afterEach(() => {
    configureTokenRefresh(null);
    setAccessToken(null);
  });

  it("does not invoke tokenRefresher or deadlock on /auth/login or /auth/refresh 401", async () => {
    let refreshCalls = 0;
    configureTokenRefresh(async () => {
      refreshCalls += 1;
      // Simulate refresh itself hitting /auth/refresh and getting a 401.
      const unauth = createUnauthenticatedApiClient();
      unauth.defaults.adapter = async (cfg) => Promise.reject(make401Error(cfg));
      await unauth.post("/auth/refresh");
      return "should-not-reach";
    });

    const anon = createApiClient();
    anon.defaults.adapter = async (cfg) => Promise.reject(make401Error(cfg));

    await expect(anon.post("/auth/login", { email: "a@b.com", password: "bad" })).rejects.toMatchObject({
      response: { status: 401 }
    });
    expect(refreshCalls).toBe(0);

    // Requests without Authorization header must also skip refresh.
    await expect(anon.get("/public/info")).rejects.toMatchObject({
      response: { status: 401 }
    });
    expect(refreshCalls).toBe(0);
  });

  it("retries with the renewed token instead of overwriting with the expired closure token", async () => {
    const seenAuthHeaders: string[] = [];
    let refreshCalls = 0;
    configureTokenRefresh(async () => {
      refreshCalls += 1;
      return "fresh-token";
    });

    const client = createApiClient("expired-token");
    client.defaults.adapter = async (cfg) => {
      const authHeader = String(cfg.headers.get?.("Authorization") ?? cfg.headers.Authorization ?? "");
      seenAuthHeaders.push(authHeader);
      if (authHeader === "Bearer expired-token") {
        throw make401Error(cfg);
      }
      return {
        data: { ok: true },
        status: 200,
        statusText: "OK",
        headers: new AxiosHeaders(),
        config: cfg
      };
    };

    const res = await client.get("/conversations");
    expect(res.data).toEqual({ ok: true });
    expect(refreshCalls).toBe(1);
    expect(seenAuthHeaders).toEqual(["Bearer expired-token", "Bearer fresh-token"]);
  });

  it("does not deadlock when tokenRefresher itself receives a 401 from /auth/refresh", async () => {
    const unauth = createUnauthenticatedApiClient();
    unauth.defaults.adapter = async (cfg) => Promise.reject(make401Error(cfg));

    let refreshCalls = 0;
    configureTokenRefresh(async () => {
      refreshCalls += 1;
      await unauth.post("/auth/refresh");
      return "never";
    });

    const client = createApiClient("stale-token-2");
    client.defaults.adapter = async (cfg) => Promise.reject(make401Error(cfg));

    await expect(client.get("/messages")).rejects.toMatchObject({
      response: { status: 401 }
    });
    expect(refreshCalls).toBe(1);
  });
});

// Keep axios imported for type parity
void axios;
