import { useCallback, type Dispatch, type SetStateAction } from "react";
import { Alert } from "react-native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import * as Clipboard from "expo-clipboard";

import {
  buildRecordingDownloadRequest,
  createConversationNote,
  createConversationRoom,
  updateConversation,
  type ConversationDetailRecord,
} from "../../api/collaboration";
import type { RootStackParamList } from "../../navigation/AppNavigator";
import fileDownloadAdapter from "../../platform/fileDownload";
import { buildConversationShareLinks } from "../../utils/invitations";
import type { PRIORITY_OPTIONS, STATUS_OPTIONS } from "../conversationDetailUtils";

interface UseConversationWorkspaceActionsOptions {
  token: string | null;
  currentUserId?: number;
  conversationId: number;
  conversationTitle?: string;
  navigation: NativeStackNavigationProp<RootStackParamList, "ConversationDetail">;
  setDetail: Dispatch<SetStateAction<ConversationDetailRecord | null>>;
  reloadConversation: () => Promise<void>;
}

export function useConversationWorkspaceActions({
  token,
  currentUserId,
  conversationId,
  conversationTitle,
  navigation,
  setDetail,
  reloadConversation,
}: UseConversationWorkspaceActionsOptions) {
  const handleCopyConversationLink = useCallback(async () => {
    const links = buildConversationShareLinks(conversationId);
    await Clipboard.setStringAsync(links.webURL);
    Alert.alert("已复制", "线程 Web 链接已复制到剪贴板。");
  }, [conversationId]);

  const handleAddNote = useCallback(
    async (draft: string) => {
      if (!token || !draft.trim()) {
        return false;
      }
      try {
        await createConversationNote(token, conversationId, draft.trim());
        await reloadConversation();
        return true;
      } catch (error) {
        console.error("[ConversationDetailScreen] Failed to create note:", error);
        Alert.alert("备注失败", "无法添加内部备注。");
        return false;
      }
    },
    [conversationId, reloadConversation, token],
  );

  const handleAssignSelf = useCallback(async () => {
    if (!token || currentUserId === undefined) {
      return;
    }
    try {
      const updated = await updateConversation(token, conversationId, {
        assignee_user_id: currentUserId,
      });
      setDetail((previous) =>
        previous ? { ...previous, conversation: updated } : previous,
      );
    } catch (error) {
      console.error("[ConversationDetailScreen] Failed to assign self:", error);
      Alert.alert("更新失败", "无法更新负责人。");
    }
  }, [conversationId, currentUserId, setDetail, token]);

  const handleUnassign = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const updated = await updateConversation(token, conversationId, {
        assignee_user_id: 0,
      });
      setDetail((previous) =>
        previous ? { ...previous, conversation: updated } : previous,
      );
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to unassign conversation:",
        error,
      );
      Alert.alert("更新失败", "无法清空负责人。");
    }
  }, [conversationId, setDetail, token]);

  const handleUpdateStatus = useCallback(
    async (status: (typeof STATUS_OPTIONS)[number]) => {
      if (!token) {
        return;
      }
      try {
        const updated = await updateConversation(token, conversationId, {
          status,
        });
        setDetail((previous) =>
          previous ? { ...previous, conversation: updated } : previous,
        );
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Failed to update status:",
          error,
        );
        Alert.alert("更新失败", "无法更新会话状态。");
      }
    },
    [conversationId, setDetail, token],
  );

  const handleUpdatePriority = useCallback(
    async (priority: (typeof PRIORITY_OPTIONS)[number]) => {
      if (!token) {
        return;
      }
      try {
        const updated = await updateConversation(token, conversationId, {
          priority,
        });
        setDetail((previous) =>
          previous ? { ...previous, conversation: updated } : previous,
        );
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Failed to update priority:",
          error,
        );
        Alert.alert("更新失败", "无法更新优先级。");
      }
    },
    [conversationId, setDetail, token],
  );

  const handleCreateMeeting = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const room = await createConversationRoom(
        token,
        conversationId,
        `${conversationTitle || "协作线程"} 会议`,
      );
      await reloadConversation();
      navigation.navigate("PreJoin", {
        roomId: room.room.id,
        title: room.room.title,
        conversationId: room.conversation_id ?? null,
        joinOptions: {
          audioEnabled: true,
          videoEnabled: true,
          cameraFacing: "front",
          speakerOn: true,
        },
      });
    } catch (error) {
      console.error("[ConversationDetailScreen] Failed to create room:", error);
      Alert.alert("创建失败", "无法从当前线程创建会议。");
    }
  }, [conversationTitle, conversationId, reloadConversation, navigation, token]);

  const handleBindContact = useCallback(
    async (contactId: number | null) => {
      if (!token) {
        return;
      }
      try {
        const updated = await updateConversation(token, conversationId, {
          contact_id: contactId,
        });
        setDetail((previous) =>
          previous ? { ...previous, conversation: updated } : previous,
        );
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Failed to bind contact:",
          error,
        );
        Alert.alert("更新失败", "无法绑定联系人。");
      }
    },
    [conversationId, setDetail, token],
  );

  const handleDownloadRecording = useCallback(
    async (recordingId: number, fileId: number, fileName: string) => {
      if (!token) {
        return;
      }
      try {
        const request = buildRecordingDownloadRequest(token, recordingId, fileId);
        const result = await fileDownloadAdapter.download(
          request,
          fileName || `recording-${fileId}`,
        );
        try {
          await fileDownloadAdapter.open(result);
        } catch {
          Alert.alert("下载完成", `文件已保存到 ${result.location}`);
        }
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Failed to download recording:",
          error,
        );
        Alert.alert("下载失败", "无法下载最近录音资产。");
      }
    },
    [token],
  );

  const handleOpenTranscript = useCallback(
    (recordingId: number) => {
      navigation.navigate("RecordingTranscript", { recordingId });
    },
    [navigation],
  );

  return {
    handleCopyConversationLink,
    handleAddNote,
    handleAssignSelf,
    handleUnassign,
    handleUpdateStatus,
    handleUpdatePriority,
    handleCreateMeeting,
    handleBindContact,
    handleDownloadRecording,
    handleOpenTranscript,
  };
}
