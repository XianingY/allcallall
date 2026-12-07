import axios, { AxiosInstance, type InternalAxiosRequestConfig } from "axios";

import { API_BASE_URL, REQUEST_TIMEOUT } from "../config";

type RetryableAxiosConfig = InternalAxiosRequestConfig & {
  _retriedAfterRefresh?: boolean;
  _refreshedAccessToken?: string;
};

let activeOrganizationId: number | null = null;

// Access token is held at module scope so a client built for one request can
// still pick up a token that was refreshed by another request. Callers may
// still pass an explicit token, which wins.
let accessToken: string | null = null;

type TokenRefresher = () => Promise<string | null>;

let tokenRefresher: TokenRefresher | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export const setActiveOrganizationHeader = (organizationId: number | null) => {
  activeOrganizationId = organizationId;
};

export const getActiveOrganizationHeader = () => activeOrganizationId;

export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

export const getAccessToken = () => accessToken;

/**
 * Register how to mint a new access token. AuthContext owns the refresh call
 * and the secure-storage write, so it wires itself in here.
 *
 * Without this, a short access-token TTL simply logs the user out: expired
 * requests fail with 401 and nothing tries to renew the token.
 */
export const configureTokenRefresh = (refresher: TokenRefresher | null) => {
  tokenRefresher = refresher;
};

// Instances are cached rather than rebuilt per call. createApiClient is called
// at 100+ sites - once per request - and each call was constructing an axios
// instance plus two interceptors. Two slots is enough: one for the signed-in
// token, one for anonymous requests, which is all the app ever uses. Keyed by
// token, so a caller that passes an explicit token still gets an instance
// bound to that token.
let cachedToken: string | null = null;
let cachedInstance: AxiosInstance | null = null;
let anonymousInstance: AxiosInstance | null = null;
let uninterceptedInstance: AxiosInstance | null = null;

const AUTH_NO_REFRESH_PATTERN = /(?:^|\/)auth\/(?:login|register|refresh|logout)(?:[/?#]|$)/i;

const isAuthNoRefreshRequest = (url?: string): boolean =>
  typeof url === "string" && AUTH_NO_REFRESH_PATTERN.test(url);

const hasAuthorizationHeader = (headers: unknown): boolean => {
  if (!headers || typeof headers !== "object") {
    return false;
  }
  const maybeAxiosHeaders = headers as { get?: (name: string) => unknown };
  if (typeof maybeAxiosHeaders.get === "function") {
    const val = maybeAxiosHeaders.get("Authorization") ?? maybeAxiosHeaders.get("authorization");
    return typeof val === "string" && val.trim().length > 0;
  }
  const record = headers as Record<string, unknown>;
  const val = record.Authorization ?? record.authorization;
  return typeof val === "string" && val.trim().length > 0;
};

/**
 * Un-intercepted client for authentication endpoints (/auth/login, /auth/refresh,
 * /auth/register, /auth/logout) so a 401 from an auth call can never recurse into
 * the 401 refresh interceptor and deadlock `refreshInFlight`.
 */
export const createUnauthenticatedApiClient = (): AxiosInstance => {
  if (!uninterceptedInstance) {
    uninterceptedInstance = axios.create({
      baseURL: API_BASE_URL,
      timeout: REQUEST_TIMEOUT,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json"
      }
    });
  }
  return uninterceptedInstance;
};

export const createApiClient = (token?: string): AxiosInstance => {
  if (!token) {
    if (!anonymousInstance) {
      anonymousInstance = buildClient(undefined);
    }
    return anonymousInstance;
  }
  if (cachedInstance && cachedToken === token) {
    return cachedInstance;
  }
  cachedInstance = buildClient(token);
  cachedToken = token;
  return cachedInstance;
};

const buildClient = (token?: string): AxiosInstance => {
  const instance = axios.create({
    baseURL: API_BASE_URL,
    timeout: REQUEST_TIMEOUT
  });

  instance.interceptors.request.use((config) => {
    const retryConfig = config as RetryableAxiosConfig;
    // Preserve the freshly renewed Authorization header on a 401 retry instead
    // of overwriting it with the expired closure `token`. We track retry state
    // as an own property on `config` (not a WeakSet) because axios's
    // `instance.request(config)` clones `config` via mergeConfig.
    if (retryConfig._retriedAfterRefresh && retryConfig._refreshedAccessToken) {
      config.headers.Authorization = `Bearer ${retryConfig._refreshedAccessToken}`;
    } else {
      const authToken = token ?? accessToken;
      if (authToken) {
        config.headers.Authorization = `Bearer ${authToken}`;
      }
    }
    if (activeOrganizationId) {
      config.headers["X-Organization-ID"] = String(activeOrganizationId);
    }
    config.headers["Content-Type"] = "application/json";
    config.headers["Accept"] = "application/json";
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      if (!axios.isAxiosError(error)) {
        return Promise.reject(error);
      }
      const config = error.config as RetryableAxiosConfig | undefined;
      const status = error.response?.status;

      // Only retry requests that actually carried a token, are not auth
      // endpoints themselves, and only once per request.
      if (
        status !== 401 ||
        !config ||
        !tokenRefresher ||
        config._retriedAfterRefresh ||
        isAuthNoRefreshRequest(config.url) ||
        !hasAuthorizationHeader(config.headers)
      ) {
        return Promise.reject(error);
      }
      config._retriedAfterRefresh = true;

      // Share one refresh across every request that failed at the same time,
      // otherwise a burst of 401s fires a burst of refresh calls.
      if (!refreshInFlight) {
        refreshInFlight = tokenRefresher()
          .catch(() => null)
          .finally(() => {
            refreshInFlight = null;
          });
      }
      const renewed = await refreshInFlight;
      if (!renewed) {
        return Promise.reject(error);
      }

      accessToken = renewed;
      config._refreshedAccessToken = renewed;
      config.headers.Authorization = `Bearer ${renewed}`;
      return instance.request(config);
    }
  );

  return instance;
};
