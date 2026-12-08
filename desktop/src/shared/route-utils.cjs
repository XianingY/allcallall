const SAFE_ROUTE_ID = /^[A-Za-z0-9_-]{1,128}$/;

function normalizeBaseURL(value) {
  return String(value || "http://localhost:5173").replace(/\/+$/, "");
}

function createRouteHelpers(baseURL) {
  const webAppURL = normalizeBaseURL(baseURL);
  const parsedBase = new URL(webAppURL);
  const webAppOrigin = parsedBase.origin;
  const basePath = parsedBase.pathname.replace(/\/+$/, "") || "/";

  function routeURL(route) {
    const normalizedRoute = route.startsWith("/") ? route : `/${route}`;
    return `${webAppURL}${normalizedRoute}`;
  }

  function isInternalWebURL(target) {
    try {
      const parsed = new URL(target);
      if (parsed.origin !== webAppOrigin) {
        return false;
      }
      if (basePath === "/") {
        return true;
      }
      return parsed.pathname === basePath || parsed.pathname.startsWith(`${basePath}/`);
    } catch {
      return false;
    }
  }

  function extractSafeId(rawTail) {
    const segment = rawTail.split(/[?#]/)[0];
    if (!SAFE_ROUTE_ID.test(segment)) {
      return null;
    }
    return encodeURIComponent(segment);
  }

  function normalizeRouteTarget(target) {
    if (!target || typeof target !== "string") {
      return null;
    }
    if (target.startsWith("allcallall://rooms/")) {
      const id = extractSafeId(target.slice("allcallall://rooms/".length));
      return id ? routeURL(`/meetings/${id}`) : null;
    }
    if (target.startsWith("allcallall://meetings/")) {
      const id = extractSafeId(target.slice("allcallall://meetings/".length));
      return id ? routeURL(`/meetings/${id}`) : null;
    }
    if (target.startsWith("allcallall://conversations/")) {
      const id = extractSafeId(target.slice("allcallall://conversations/".length));
      return id ? routeURL(`/conversations/${id}`) : null;
    }
    if (target.startsWith("allcallall://invite/")) {
      const code = extractSafeId(target.slice("allcallall://invite/".length));
      return code ? routeURL(`/invite/${code}`) : null;
    }
    if (target === "allcallall://meetings" || target.startsWith("allcallall://meetings?")) {
      return routeURL("/meetings");
    }
    if (target.startsWith("/rooms/")) {
      const id = extractSafeId(target.slice("/rooms/".length));
      return id ? routeURL(`/meetings/${id}`) : null;
    }
    if (target.startsWith("/meetings/")) {
      const id = extractSafeId(target.slice("/meetings/".length));
      return id ? routeURL(`/meetings/${id}`) : null;
    }
    if (target.startsWith("/conversations/")) {
      const id = extractSafeId(target.slice("/conversations/".length));
      return id ? routeURL(`/conversations/${id}`) : null;
    }
    if (target.startsWith("/invite/")) {
      const code = extractSafeId(target.slice("/invite/".length));
      return code ? routeURL(`/invite/${code}`) : null;
    }
    if (target === "/meetings") {
      return routeURL("/meetings");
    }
    if (isInternalWebURL(target)) {
      return new URL(target).toString();
    }
    return null;
  }

  return {
    webAppURL,
    webAppOrigin,
    routeURL,
    isInternalWebURL,
    normalizeRouteTarget,
  };
}

module.exports = {
  createRouteHelpers,
  normalizeBaseURL,
};
