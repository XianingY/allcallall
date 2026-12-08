import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Linking } from "react-native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import {
  createWorkflowRun,
  fetchWorkflowRun,
  processWorkflowRun,
  submitToolApprovalDecision,
  type AgentCitation,
  type CreateWorkflowRequest,
  type ToolApprovalRecord,
  type WorkflowResult,
} from "../../api/agent";
import {
  fetchKnowledgeSource,
  type KnowledgeSourceDetail,
} from "../../api/knowledge";
import type { RootStackParamList } from "../../navigation/AppNavigator";
import ChatRealtimeService from "../../services/ChatRealtimeService";
import {
  WORKFLOW_TASK_ORDER,
  WORKFLOW_TERMINAL_STATUSES,
  workflowStatusLabel,
} from "../conversationDetailUtils";

interface UseConversationWorkflowOptions {
  token: string | null;
  conversationId: number;
  meetingTranscriptReady: boolean;
  pendingApprovalCountHint?: number;
  navigation: NativeStackNavigationProp<RootStackParamList, "ConversationDetail">;
  reloadConversation: () => Promise<void>;
}

export function useConversationWorkflow({
  token,
  conversationId,
  meetingTranscriptReady,
  pendingApprovalCountHint,
  navigation,
  reloadConversation,
}: UseConversationWorkflowOptions) {
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowResult | null>(
    null,
  );
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [workflowDebugVisible, setWorkflowDebugVisible] = useState(false);
  const [citationPreview, setCitationPreview] = useState<AgentCitation | null>(
    null,
  );
  const [knowledgePreview, setKnowledgePreview] =
    useState<KnowledgeSourceDetail | null>(null);

  const activeWorkflowId = activeWorkflow?.workflow.id;
  const activeWorkflowStatus = activeWorkflow?.workflow.status;

  useEffect(() => {
    if (!token || !activeWorkflowId || !activeWorkflowStatus) {
      return;
    }
    if (WORKFLOW_TERMINAL_STATUSES.has(activeWorkflowStatus)) {
      return;
    }
    let cancelled = false;
    const refreshWorkflow = () => {
      void fetchWorkflowRun(token, activeWorkflowId)
        .then((next) => {
          if (cancelled) return;
          setActiveWorkflow(next);
          if (WORKFLOW_TERMINAL_STATUSES.has(next.workflow.status)) {
            void reloadConversation();
          }
        })
        .catch((error) => {
          console.error(
            "[ConversationDetailScreen] Workflow refresh failed:",
            error,
          );
        });
    };
    const handleWorkflowEvent = (event: {
      event: string;
      organization_id: number;
      payload: unknown;
    }) => {
      if (event.event !== "workflow.updated") return;
      const payload = event.payload as
        | {
            workflow_run_id?: number | string;
            conversation_id?: number | string;
          }
        | undefined;
      if (payload?.workflow_run_id != null) {
        if (String(payload.workflow_run_id) !== String(activeWorkflowId)) return;
      } else if (payload?.conversation_id != null) {
        if (String(payload.conversation_id) !== String(conversationId)) return;
      } else {
        return;
      }
      refreshWorkflow();
    };
    ChatRealtimeService.on("event", handleWorkflowEvent);
    return () => {
      cancelled = true;
      ChatRealtimeService.off("event", handleWorkflowEvent);
    };
  }, [
    activeWorkflowId,
    activeWorkflowStatus,
    conversationId,
    reloadConversation,
    token,
  ]);

  const pendingApprovals = useMemo(
    () =>
      activeWorkflow?.approvals?.filter((item) => item.status === "pending") ??
      [],
    [activeWorkflow],
  );
  const agentStatusLabel = workflowStatusLabel(
    activeWorkflow,
    pendingApprovalCountHint ?? pendingApprovals.length,
    workflowLoading,
  );
  const completedTaskCount =
    activeWorkflow?.tasks.filter((item) => item.status === "ready").length ?? 0;
  const executedApprovalCount =
    activeWorkflow?.approvals.filter((item) => item.status === "executed")
      .length ?? 0;
  const rejectedApprovalCount =
    activeWorkflow?.approvals.filter((item) => item.status === "rejected")
      .length ?? 0;
  const orderedWorkflowTasks = useMemo(
    () =>
      [...(activeWorkflow?.tasks ?? [])].sort(
        (left, right) =>
          WORKFLOW_TASK_ORDER.indexOf(left.name) -
          WORKFLOW_TASK_ORDER.indexOf(right.name),
      ),
    [activeWorkflow?.tasks],
  );

  const runMeetingAgent = useCallback(
    async (input: {
      preset?: CreateWorkflowRequest["preset"];
      goal?: string;
    }) => {
      if (!token) return false;
      if (
        (input.preset ?? "meeting_brief") === "meeting_brief" &&
        !meetingTranscriptReady
      ) {
        Alert.alert(
          "会议转写尚未就绪",
          "会议复盘必须基于已完成的录音转写。请等待转写完成后重试。",
        );
        return false;
      }
      try {
        setWorkflowLoading(true);
        const created = await createWorkflowRun(token, {
          conversation_id: conversationId,
          preset: input.preset ?? "meeting_brief",
          goal: input.goal,
        });
        const processed = await processWorkflowRun(token, created.workflow.id);
        setActiveWorkflow(processed);
        if (processed.workflow.status === "ready") {
          await reloadConversation();
        } else if (processed.workflow.status === "requires_action") {
          Alert.alert(
            "等待审批",
            "Meeting Agent 已完成分析，但写回线程前还需要审批。",
          );
        } else if (processed.workflow.status === "failed") {
          Alert.alert(
            "Agent 运行失败",
            processed.workflow.error_message || "workflow 执行失败。",
          );
        }
        return processed.workflow.status !== "failed";
      } catch (e) {
        console.error("Run Meeting Agent failed", e);
        Alert.alert("Agent 调用失败");
        return false;
      } finally {
        setWorkflowLoading(false);
      }
    },
    [conversationId, reloadConversation, meetingTranscriptReady, token],
  );

  const handleAskAgent = useCallback(
    async (draft: string) => {
      const goal = draft.trim();
      return runMeetingAgent({ goal: goal || undefined });
    },
    [runMeetingAgent],
  );

  const handleApprovalDecision = useCallback(
    async (approval: ToolApprovalRecord, decision: "approve" | "reject") => {
      if (!token) return;
      try {
        setWorkflowLoading(true);
        const updated = await submitToolApprovalDecision(
          token,
          approval.id,
          decision,
        );
        const processed = await processWorkflowRun(token, updated.workflow.id);
        setActiveWorkflow(processed);
        await reloadConversation();
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Approval submission failed:",
          error,
        );
        Alert.alert("审批失败", "无法处理当前工具审批。");
      } finally {
        setWorkflowLoading(false);
      }
    },
    [reloadConversation, token],
  );

  const handleCitationPress = useCallback(
    async (citation: AgentCitation) => {
      if (!token) return;
      if (citation.knowledge_source_id) {
        try {
          const detail = await fetchKnowledgeSource(
            token,
            citation.knowledge_source_id,
          );
          setKnowledgePreview(detail);
          setCitationPreview(null);
          return;
        } catch (error) {
          console.error(
            "[ConversationDetailScreen] Knowledge citation load failed:",
            error,
          );
          Alert.alert("加载失败", "无法打开知识源预览。");
          return;
        }
      }
      if (
        citation.source_type === "meeting_transcript" &&
        citation.recording_session_id
      ) {
        navigation.navigate("RecordingTranscript", {
          recordingId: citation.recording_session_id,
          segmentId: citation.transcript_segment_id,
          startMs: citation.start_ms,
        });
        return;
      }
      if (citation.origin_url) {
        try {
          await Linking.openURL(citation.origin_url);
          return;
        } catch (error) {
          console.error(
            "[ConversationDetailScreen] Citation URL open failed:",
            error,
          );
        }
      }
      if (
        citation.conversation_id &&
        citation.conversation_id !== conversationId
      ) {
        navigation.navigate("ConversationDetail", {
          conversationId: citation.conversation_id,
        });
        return;
      }
      setCitationPreview(citation);
      setKnowledgePreview(null);
    },
    [conversationId, navigation, token],
  );

  const handleProcessCurrentWorkflow = useCallback(async () => {
    if (!token || !activeWorkflow) {
      return;
    }
    try {
      setWorkflowLoading(true);
      const next = await processWorkflowRun(token, activeWorkflow.workflow.id);
      setActiveWorkflow(next);
      await reloadConversation();
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Workflow process failed:",
        error,
      );
      Alert.alert("处理失败", "无法推进 workflow。");
    } finally {
      setWorkflowLoading(false);
    }
  }, [activeWorkflow, reloadConversation, token]);

  const handleOpenWorkflowDebug = useCallback(() => {
    setWorkflowDebugVisible(true);
  }, []);
  const handleCloseWorkflowDebug = useCallback(() => {
    setWorkflowDebugVisible(false);
  }, []);
  const handleCloseKnowledgePreview = useCallback(() => {
    setKnowledgePreview(null);
  }, []);
  const handleCloseCitationPreview = useCallback(() => {
    setCitationPreview(null);
  }, []);

  return {
    activeWorkflow,
    setActiveWorkflow,
    workflowLoading,
    workflowDebugVisible,
    citationPreview,
    knowledgePreview,
    pendingApprovals,
    agentStatusLabel,
    completedTaskCount,
    executedApprovalCount,
    rejectedApprovalCount,
    orderedWorkflowTasks,
    runMeetingAgent,
    handleAskAgent,
    handleApprovalDecision,
    handleCitationPress,
    handleProcessCurrentWorkflow,
    handleOpenWorkflowDebug,
    handleCloseWorkflowDebug,
    handleCloseKnowledgePreview,
    handleCloseCitationPreview,
  };
}
