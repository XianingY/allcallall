import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildConversationShareLinks,
  buildInvitationShareLinks,
  buildMeetingShareLinks,
  parseConversationIdFromURL,
  parseInvitationCodeFromURL,
  parseMeetingIdFromURL,
  parseRoomIdFromURL,
} from "./links";

describe("shared link builders and parsers", () => {
  it("builds normalized web and app share links", () => {
    assert.deepEqual(buildMeetingShareLinks(12, "https://app.example.com///"), {
      appURL: "allcallall://rooms/12",
      webURL: "https://app.example.com/meetings/12",
    });
    assert.deepEqual(buildConversationShareLinks(34, "https://app.example.com/"), {
      appURL: "allcallall://conversations/34",
      webURL: "https://app.example.com/conversations/34",
    });
    assert.deepEqual(buildInvitationShareLinks("  abc_123  ", "https://app.example.com"), {
      appURL: "allcallall://invite/abc_123",
      webURL: "https://app.example.com/invite/abc_123",
    });
  });

  it("parses meeting/room IDs from both canonical /meetings and legacy /rooms routes", () => {
    assert.equal(parseMeetingIdFromURL("https://app.example.com/meetings/42?join=1"), 42);
    assert.equal(parseMeetingIdFromURL("https://app.example.com/rooms/42?join=1"), 42);
    assert.equal(parseMeetingIdFromURL("allcallall://meetings/7#prejoin"), 7);
    assert.equal(parseMeetingIdFromURL("allcallall://rooms/7#prejoin"), 7);
    assert.equal(parseRoomIdFromURL("https://app.example.com/meetings/88"), 88);
  });

  it("parses conversation IDs and invitation codes", () => {
    assert.equal(parseConversationIdFromURL("https://app.example.com/conversations/99"), 99);
    assert.equal(parseConversationIdFromURL("allcallall://conversations/15?open=1"), 15);
    assert.equal(parseInvitationCodeFromURL("https://app.example.com/invite/abc-123?utm=test"), "abc-123");
    assert.equal(parseInvitationCodeFromURL("allcallall://invite/xyz_9#open"), "xyz_9");
  });

  it("rejects malformed, traversal, or non-positive values", () => {
    assert.equal(parseMeetingIdFromURL("https://app.example.com/meetings/0"), null);
    assert.equal(parseMeetingIdFromURL("https://app.example.com/meetings/-5"), null);
    assert.equal(parseMeetingIdFromURL("https://app.example.com/meetings/42/extra"), null);
    assert.equal(parseMeetingIdFromURL("allcallall://rooms/../../admin"), null);
    assert.equal(parseConversationIdFromURL("https://app.example.com/conversations/1.5"), null);
    assert.equal(parseInvitationCodeFromURL("allcallall://invite/../../secret"), null);
    assert.equal(parseInvitationCodeFromURL("https://app.example.com/invite/foo/bar"), null);
    assert.equal(parseInvitationCodeFromURL(null), null);
    assert.equal(parseMeetingIdFromURL(undefined), null);
  });
});
