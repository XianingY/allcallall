import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, View, useWindowDimensions } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";

import { listWorkflowRuns } from "../api/agent";
import {
  fetchConversationDetail,
  fetchRecording,
  listConversationNotes,
  listMessages,
  markConversationRead,
  type ConversationDetailRecord,
  type ConversationNoteRecord,
  type MessageRecord,
  type RecordingRecord,
} from "../api/collaboration";
import { listContacts, type User } from "../api/users";
import { useAuthContext } from "../context/AuthContext";
import { useOrganization } from "../context/OrganizationContext";
import { useConversationRealtime } from "../hooks/useConversationRealtime";
import { RootStackParamList } from "../navigation/AppNavigator";
import { applyConversationDetailPatch } from "../services/conversationRealtimeReducer";
import {
  ConversationDetailModals,
  MessagePane,
  WorkspacePane,
  styles,
  useConversationMessages,
  useConversationWorkflow,
  useConversationWorkspaceActions,
} from "./conversationDetail";
import { meetingTranscriptStatusLabel } from "./conversationDetailUtils";

type Props = NativeStackScreenProps<RootStackParamList, "ConversationDetail">;

const ConversationDetailScreen: React.FC<Props> = ({ route, navigation }) => {
  const { token, user } = useAuthContext();
  const { currentOrganization } = useOrganization();
  const { width } = useWindowDimensions();

  const [detail, setDetail] = useState<ConversationDetailRecord | null>(null);
  const [contacts, setContacts] = useState<User[]>([]);
  const [notes, setNotes] = useState<ConversationNoteRecord[]>([]);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [loadingMorePrev, setLoadingMorePrev] = useState(false);
  const [hasMorePrev, setHasMorePrev] = useState(false);
  const [latestRecording, setLatestRecording] =
    useState<RecordingRecord | null>(null);
  const [loading, setLoading] = useState(false);

  const conversationId =
    route.params.conversationId ?? route.params.conversation?.id ?? 0;

  const conversation = useMemo(
    () =>
      detail?.conversation ??
      route.params.conversation ?? {
        id: conversationId,
        organization_id: currentOrganization?.id ?? 0,
        type: "direct",
        title: "协作线程",
        status: "open",
        priority: "normal",
        unread_count: 0,
      },
    [
      conversationId,
      currentOrganization?.id,
      detail?.conversation,
      route.params.conversation,
    ],
  );
  const isWideScreen = width >= 1180;

  const agentContext = detail?.workspace.agent_context;
  const directTranscriptCount = agentContext?.transcript_segment_count ?? 0;
  const meetingTranscriptCount =
    agentContext?.meeting_transcript_segment_count ??
    detail?.workspace.latest_recording?.transcription?.segment_count ??
    0;
  const meetingTranscriptionStatus =
    agentContext?.meeting_transcription_status ||
    detail?.workspace.latest_recording?.transcription?.status;
  const meetingTranscriptionError =
    agentContext?.meeting_transcription_error ||
    detail?.workspace.latest_recording?.transcription?.error_message;
  const transcriptStatusText = meetingTranscriptStatusLabel(
    meetingTranscriptionStatus,
    meetingTranscriptCount,
    directTranscriptCount,
    meetingTranscriptionError,
  );
  const meetingTranscriptReady =
    meetingTranscriptionStatus === "ready" && meetingTranscriptCount > 0;

  const setActiveWorkflowRef = useRef<
    ((workflow: Parameters<typeof workflowState.setActiveWorkflow>[0]) => void) | null
  >(null);

  const loadData = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      setLoading(true);
      const [nextDetail, nextMessages, nextNotes, nextContacts, nextWorkflows] =
        await Promise.all([
          fetchConversationDetail(token, conversationId),
          listMessages(token, conversationId),
          listConversationNotes(token, conversationId),
          listContacts(token),
          listWorkflowRuns(token, { conversation_id: conversationId, limit: 20 }),
        ]);
      const nextRecording =
        nextDetail.workspace?.latest_recording ??
        (nextDetail.conversation.latest_recording_id
          ? await fetchRecording(
              token,
              nextDetail.conversation.latest_recording_id,
            )
          : null);
      setDetail(nextDetail);
      setContacts(nextContacts);
      setNotes(nextNotes);
      setMessages(nextMessages.messages);
      setHasMorePrev(Boolean(nextMessages.has_more_prev));
      setLatestRecording(nextRecording);
      setActiveWorkflowRef.current?.(nextWorkflows[0] ?? null);
      await markConversationRead(token, conversationId);
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to load conversation detail:",
        error,
      );
      Alert.alert("加载失败", "无法加载协作线程详情。");
    } finally {
      setLoading(false);
    }
  }, [conversationId, token]);

  const workflowState = useConversationWorkflow({
    token,
    conversationId,
    meetingTranscriptReady,
    pendingApprovalCountHint: agentContext?.pending_approval_count,
    navigation,
    reloadConversation: loadData,
  });
  setActiveWorkflowRef.current = workflowState.setActiveWorkflow;

  const refreshNotes = useCallback(async () => {
    if (!token) return;
    try {
      setNotes(await listConversationNotes(token, conversationId));
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to refresh notes:",
        error,
      );
    }
  }, [conversationId, token]);

  const recordingIdRef = useRef<number | null>(null);
  useEffect(() => {
    recordingIdRef.current = detail?.conversation.latest_recording_id ?? null;
  }, [detail]);

  const refreshRecording = useCallback(async () => {
    const recordingId = recordingIdRef.current;
    if (!token || !recordingId) return;
    try {
      setLatestRecording(await fetchRecording(token, recordingId));
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to refresh recording:",
        error,
      );
    }
  }, [token]);

  const loadMorePrev = useCallback(async () => {
    if (!token || loadingMorePrev || !hasMorePrev || messages.length === 0) {
      return;
    }
    try {
      setLoadingMorePrev(true);
      const oldestId = messages[0].id;
      const page = await listMessages(token, conversationId, {
        beforeId: oldestId,
        limit: 50,
      });
      setMessages((previous) => [...page.messages, ...previous]);
      setHasMorePrev(Boolean(page.has_more_prev));
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to load earlier messages:",
        error,
      );
      Alert.alert("加载失败", "无法加载更早的消息。");
    } finally {
      setLoadingMorePrev(false);
    }
  }, [conversationId, hasMorePrev, loadingMorePrev, messages, token]);

  const appendMessage = useCallback(
    (incoming: MessageRecord) => {
      if (incoming.conversation_id !== conversationId) {
        return;
      }
      setMessages((previous) => {
        if (previous.some((item) => item.id === incoming.id)) {
          return previous;
        }
        return [...previous, incoming];
      });
    },
    [conversationId],
  );

  const mergeMessage = useCallback(
    (incoming: MessageRecord) => {
      if (incoming.conversation_id !== conversationId) {
        return;
      }
      setMessages((previous) =>
        previous.some((item) => item.id === incoming.id)
          ? previous.map((item) => (item.id === incoming.id ? incoming : item))
          : [...previous, incoming],
      );
    },
    [conversationId],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useConversationRealtime({
    token,
    organizationId: currentOrganization?.id,
    onOpen: () => {
      void loadData();
    },
    onConversationUpdated: (payload) => {
      setDetail((previous) => applyConversationDetailPatch(previous, payload));
    },
    onMessageCreated: appendMessage,
    onMessageUpdated: mergeMessage,
    onMessageRecalled: mergeMessage,
    onMessageDeleted: mergeMessage,
    onNoteCreated: () => {
      void refreshNotes();
    },
    onRecordingUpdated: () => {
      void refreshRecording();
    },
    onRoomStateUpdated: () => {
      void loadData();
    },
    onRoomEnded: () => {
      void loadData();
    },
  });

  const messageActions = useConversationMessages({
    token,
    conversationId,
    appendMessage,
    mergeMessage,
  });

  const workspaceActions = useConversationWorkspaceActions({
    token,
    currentUserId: user?.id,
    conversationId,
    conversationTitle: conversation.title,
    navigation,
    setDetail,
    reloadConversation: loadData,
  });

  const assigneeLabel = useMemo(() => {
    if (conversation.assignee_user_id === user?.id) {
      return "我";
    }
    return (
      conversation.assignee_display_name ||
      conversation.assignee_email ||
      "未指派"
    );
  }, [
    conversation.assignee_display_name,
    conversation.assignee_email,
    conversation.assignee_user_id,
    user?.id,
  ]);

  const boundContact = useMemo(
    () => contacts.find((item) => item.id === conversation.contact_id),
    [contacts, conversation.contact_id],
  );

  const handleMessageRefresh = useCallback(() => {
    void loadData();
  }, [loadData]);

  const workspacePaneProps = {
    conversation,
    workspace: detail?.workspace,
    latestRoom: detail?.latest_room,
    latestFollowup: detail?.latest_followup,
    assigneeLabel,
    boundContact,
    agentContext,
    contacts,
    notes,
    latestRecording,
    activeWorkflow: workflowState.activeWorkflow,
    pendingApprovals: workflowState.pendingApprovals,
    completedTaskCount: workflowState.completedTaskCount,
    executedApprovalCount: workflowState.executedApprovalCount,
    rejectedApprovalCount: workflowState.rejectedApprovalCount,
    transcriptStatusText,
    agentStatusLabel: workflowState.agentStatusLabel,
    meetingTranscriptReady,
    workflowLoading: workflowState.workflowLoading,
    navigation,
    onCopyLink: workspaceActions.handleCopyConversationLink,
    onCreateMeeting: workspaceActions.handleCreateMeeting,
    onAssignSelf: workspaceActions.handleAssignSelf,
    onUnassign: workspaceActions.handleUnassign,
    onRunMeetingAgent: workflowState.runMeetingAgent,
    onOpenWorkflowDebug: workflowState.handleOpenWorkflowDebug,
    onCitationPress: workflowState.handleCitationPress,
    onApprovalDecision: workflowState.handleApprovalDecision,
    onUpdateStatus: workspaceActions.handleUpdateStatus,
    onUpdatePriority: workspaceActions.handleUpdatePriority,
    onBindContact: workspaceActions.handleBindContact,
    onDownloadRecording: workspaceActions.handleDownloadRecording,
    onAddNote: workspaceActions.handleAddNote,
  };

  const messagePaneProps = {
    messages,
    loading,
    hasMorePrev,
    loadingMorePrev,
    sending: messageActions.sending,
    workflowLoading: workflowState.workflowLoading,
    currentUserId: user?.id,
    pendingAttachments: messageActions.pendingAttachments,
    uploadingAttachment: messageActions.uploadingAttachment,
    onRefresh: handleMessageRefresh,
    onLoadMorePrev: loadMorePrev,
    onSend: messageActions.handleSend,
    onAskAgent: workflowState.handleAskAgent,
    onOpenTranscript: workspaceActions.handleOpenTranscript,
    onLongPressMessage: messageActions.handleOpenActionMenu,
    onDownloadAttachment: messageActions.handleDownloadAttachment,
    onPickAttachment: messageActions.handlePickAttachment,
    onRemovePendingAttachment: messageActions.handleRemovePendingAttachment,
  };

  return (
    <View style={styles.container}>
      {isWideScreen ? (
        <View style={styles.desktopLayout}>
          <ScrollView
            style={styles.workspaceColumn}
            contentContainerStyle={styles.workspaceColumnContent}
          >
            <WorkspacePane {...workspacePaneProps} />
          </ScrollView>
          <View style={styles.messageColumn}>
            <MessagePane {...messagePaneProps} />
          </View>
        </View>
      ) : (
        <>
          <WorkspacePane {...workspacePaneProps} />
          <MessagePane {...messagePaneProps} />
        </>
      )}

      <ConversationDetailModals
        knowledgePreview={workflowState.knowledgePreview}
        citationPreview={workflowState.citationPreview}
        workflowDebugVisible={workflowState.workflowDebugVisible}
        activeWorkflow={workflowState.activeWorkflow}
        orderedTasks={workflowState.orderedWorkflowTasks}
        workflowLoading={workflowState.workflowLoading}
        token={token}
        actionMenuMessage={messageActions.actionMenuMessage}
        editingMessage={messageActions.editingMessage}
        editDraft={messageActions.editDraft}
        savingEdit={messageActions.savingEdit}
        currentUserId={user?.id}
        onCloseKnowledgePreview={workflowState.handleCloseKnowledgePreview}
        onCloseCitationPreview={workflowState.handleCloseCitationPreview}
        onCloseWorkflowDebug={workflowState.handleCloseWorkflowDebug}
        onCloseActionMenu={messageActions.handleCloseActionMenu}
        onStartEditMessage={messageActions.handleStartEditMessage}
        onRecallMessage={messageActions.handleRecallMessage}
        onDeleteMessage={messageActions.handleDeleteMessage}
        onDraftChange={messageActions.setEditDraft}
        onCloseEditMessage={messageActions.handleCloseEditMessage}
        onSaveEditMessage={messageActions.handleSaveEditMessage}
        onProcessCurrentWorkflow={workflowState.handleProcessCurrentWorkflow}
      />
    </View>
  );
};

export default ConversationDetailScreen;
