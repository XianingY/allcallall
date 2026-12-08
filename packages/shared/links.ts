/**
 * Share-link construction shared by the web and mobile clients.
 *
 * The web app never had a way to share a meeting, and mobile built the URL as
 * /rooms/:id - a route the web app does not serve, so the recipient landed in
 * Inbox instead of the meeting. Keeping one implementation means a path can
 * only be wrong in one place, and both clients are wrong together rather than
 * one silently working.
 *
 * The web route is /meetings/:id; the app deep link stays allcallall://rooms/:id
 * because that is what the mobile app already registers.
 */

export interface ShareLinks {
  /** Deep link that opens the native app. */
  appURL: string;
  /** https URL that opens the same thing in a browser. */
  webURL: string;
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

export function buildMeetingShareLinks(roomId: number, webOrigin: string): ShareLinks {
  const origin = normalizeOrigin(webOrigin);
  return {
    appURL: `allcallall://rooms/${roomId}`,
    webURL: `${origin}/meetings/${roomId}`,
  };
}

export function buildConversationShareLinks(conversationId: number, webOrigin: string): ShareLinks {
  const origin = normalizeOrigin(webOrigin);
  return {
    appURL: `allcallall://conversations/${conversationId}`,
    webURL: `${origin}/conversations/${conversationId}`,
  };
}

export function buildInvitationShareLinks(code: string, webOrigin: string): ShareLinks {
  const origin = normalizeOrigin(webOrigin);
  const trimmed = code.trim();
  return {
    appURL: `allcallall://invite/${trimmed}`,
    webURL: `${origin}/invite/${trimmed}`,
  };
}

const SAFE_ROUTE_TOKEN = /^[A-Za-z0-9_-]{1,128}$/;

function extractRouteSegment(value: string | null | undefined, prefixes: readonly string[]): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  for (const prefix of prefixes) {
    if (prefix.includes("://")) {
      if (trimmed.startsWith(prefix)) {
        const tail = trimmed.slice(prefix.length).split(/[?#]/)[0];
        return tail || null;
      }
      continue;
    }
    const index = trimmed.indexOf(prefix);
    if (index >= 0) {
      const tail = trimmed.slice(index + prefix.length).split(/[?#]/)[0];
      return tail || null;
    }
  }
  return null;
}

function parsePositiveIntSegment(segment: string | null): number | null {
  if (!segment || !/^\d+$/.test(segment)) {
    return null;
  }
  const parsed = Number(segment);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Extracts an invitation code from web (/invite/:code) or app (allcallall://invite/:code) URLs. */
export function parseInvitationCodeFromURL(value: string | null | undefined): string | null {
  const segment = extractRouteSegment(value, ["allcallall://invite/", "/invite/"]);
  if (!segment || !SAFE_ROUTE_TOKEN.test(segment)) {
    return null;
  }
  return segment;
}

/**
 * Extracts a positive integer meeting/room ID from web (/meetings/:id, /rooms/:id)
 * or app (allcallall://meetings/:id, allcallall://rooms/:id) URLs.
 */
export function parseMeetingIdFromURL(value: string | null | undefined): number | null {
  const segment = extractRouteSegment(value, [
    "allcallall://meetings/",
    "allcallall://rooms/",
    "/meetings/",
    "/rooms/",
  ]);
  return parsePositiveIntSegment(segment);
}

/** Alias kept for mobile callers that refer to meetings as rooms. */
export const parseRoomIdFromURL = parseMeetingIdFromURL;

/** Extracts a positive integer conversation ID from web or app URLs. */
export function parseConversationIdFromURL(value: string | null | undefined): number | null {
  const segment = extractRouteSegment(value, ["allcallall://conversations/", "/conversations/"]);
  return parsePositiveIntSegment(segment);
}
