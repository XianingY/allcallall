import {
  buildConversationShareLinks as buildConversationShareLinksFromShared,
  buildMeetingShareLinks,
  parseConversationIdFromURL,
  parseInvitationCodeFromURL,
  parseRoomIdFromURL,
} from "@allcallall/shared";

export {
  parseConversationIdFromURL,
  parseInvitationCodeFromURL,
  parseRoomIdFromURL,
};

// Both of these delegate to @allcallall/shared so web and mobile cannot build
// or parse different URLs for the same thing. The paths themselves (and why
// /meetings rather than /rooms) are documented in packages/shared/links.ts.
export const buildRoomShareLinksWithOrigin = (roomId: number, webOrigin: string) =>
  buildMeetingShareLinks(roomId, webOrigin);

export const buildConversationShareLinksWithOrigin = (conversationId: number, webOrigin: string) =>
  buildConversationShareLinksFromShared(conversationId, webOrigin);
