import type { components } from "@allcallall/api-types";

export type APISchemas = components["schemas"];

export type OrganizationRecord = APISchemas["Organization"];
export type OrganizationPolicyRecord = APISchemas["OrganizationPolicy"];
export type ConversationRecord = APISchemas["Conversation"];
export type ConversationNoteRecord = APISchemas["ConversationNote"];
export type ConversationFollowupRecord = APISchemas["ConversationFollowup"];
export type MeetingSummaryCard = APISchemas["MeetingSummary"];
export type ConversationDetailRecord = APISchemas["ConversationDetail"];
export type MessageRecord = APISchemas["Message"];
export type RoomMemberRecord = APISchemas["RoomMember"];
export type RoomEventRecord = APISchemas["RoomEvent"];
export type RecordingSessionRecord = APISchemas["RecordingSession"];
export type RecordingFileRecord = APISchemas["RecordingFile"];
export type RecordingTranscriptionRecord = APISchemas["RecordingTranscription"];
export type RecordingRecord = APISchemas["Recording"];
export type MeetingTranscriptSegmentRecord = APISchemas["MeetingTranscriptSegment"];
export type RecordingTranscriptPage = APISchemas["RecordingTranscriptPage"];
export type RoomRecord = APISchemas["Room"];
export type RoomListItemRecord = APISchemas["RoomListItem"];
export type RoomOfferAnswer = APISchemas["RoomOfferAnswer"];
export type PipelineStageRecord = APISchemas["PipelineStage"];
export type PipelineRecord = APISchemas["Pipeline"];
export type DealRecord = APISchemas["Deal"];
export type DealActivityRecord = APISchemas["DealActivity"];
export type Pagination = APISchemas["Pagination"];
export type DealPage = APISchemas["DealPage"];
export type CreateConversationPayload = APISchemas["CreateConversationRequest"];
export type UpdateConversationPayload = APISchemas["UpdateConversationRequest"];
export type CreateRoomPayload = APISchemas["CreateRoomRequest"];
export type RoomIceCandidatePayload = APISchemas["RoomIceCandidateRequest"];
export type RoomMediaStatePayload = APISchemas["RoomMediaStateRequest"];
export type RecordingPage = APISchemas["RecordingPage"];
export type MessagePage = APISchemas["MessagePage"];
export type CreateMessagePayload = APISchemas["CreateMessageRequest"];
export type UpdateMessagePayload = APISchemas["UpdateMessageRequest"];
export type AttachmentRecord = APISchemas["Attachment"];
export type CreateDealPayload = APISchemas["CreateDealRequest"];

export interface ConversationWorkspaceRecord {
  latest_meeting?: RoomListItemRecord | null;
  latest_recording?: RecordingRecord | null;
  meeting_summary?: MeetingSummaryCard | null;
  latest_note?: ConversationNoteRecord | null;
  agent_context: {
    latest_call_id?: string;
    transcript_segment_count: number;
    latest_transcript_at?: string | null;
    meeting_transcription_status?: string;
    meeting_transcription_error?: string;
    meeting_transcript_segment_count?: number;
    latest_meeting_transcript_at?: string | null;
    latest_memory_keys?: string[];
    last_agent_run_at?: string | null;
    last_agent_status?: string;
    last_workflow_id?: number | null;
    last_workflow_preset?: string;
    pending_approval_count?: number;
    knowledge_source_count?: number;
  };
  assignee_user_id?: number | null;
  assignee_label?: string;
  status: string;
  priority: string;
}

export interface MeetingJoinOptions {
  audioEnabled: boolean;
  videoEnabled: boolean;
  cameraFacing: "front" | "back";
  speakerOn: boolean;
}

export interface MeetingParticipantView {
  user_id: number;
  display_name: string;
  email: string;
  is_host: boolean;
  connection_state: string;
  audio_enabled: boolean;
  video_enabled: boolean;
}

export interface MeetingDeviceState {
  audioEnabled: boolean;
  videoEnabled: boolean;
  speakerOn: boolean;
  cameraFacing: "front" | "back";
}

export interface MeetingControlState {
  joined: boolean;
  joining: boolean;
  connectionState:
    | "idle"
    | "connecting"
    | "connected"
    | "reconnecting"
    | "failed";
}

export interface PageRequest {
  limit?: number;
  offset?: number;
}

export interface ConversationPage {
  conversations: ConversationRecord[];
  pagination: Pagination;
}

/** Classified error thrown by recallMessage for caller-specific user messaging. */
export type RecallMessageError =
  | { kind: "window-expired" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };

/** Upload descriptor: native uses file:// uri, web supplies the underlying Blob. */
export interface AttachmentFileInfo {
  uri: string;
  name: string;
  type?: string;
  blob?: Blob;
}

export interface MessageSearchHit {
  id: string;
  conversation_id: number;
  message_id: number;
  sender_display_name?: string;
  sender_email?: string;
  body: string;
  created_at: string;
}
