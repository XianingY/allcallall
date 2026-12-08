import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";

import {
  buildAttachmentDownloadSource,
  createMessage,
  deleteMessage,
  recallMessage,
  updateMessage,
  uploadConversationAttachment,
  type AttachmentRecord,
  type MessageRecord,
  type RecallMessageError,
} from "../../api/collaboration";
import {
  MAX_ATTACHMENT_BYTES,
  hasNativeAttachmentPicker,
  pickAttachmentFile,
} from "../../platform/attachmentPicker";
import fileDownloadAdapter from "../../platform/fileDownload";
import { createSingleFlight } from "../launchActionGuards";

interface UseConversationMessagesOptions {
  token: string | null;
  conversationId: number;
  appendMessage: (incoming: MessageRecord) => void;
  mergeMessage: (incoming: MessageRecord) => void;
}

export function useConversationMessages({
  token,
  conversationId,
  appendMessage,
  mergeMessage,
}: UseConversationMessagesOptions) {
  const [sending, setSending] = useState(false);
  const sendFlight = useRef(createSingleFlight()).current;
  const [pendingAttachments, setPendingAttachments] = useState<
    AttachmentRecord[]
  >([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [actionMenuMessage, setActionMenuMessage] =
    useState<MessageRecord | null>(null);
  const [editingMessage, setEditingMessage] = useState<MessageRecord | null>(
    null,
  );
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const handleSend = useCallback(
    async (draft: string) => {
      if (!token || !draft.trim()) return false;
      if (sendFlight.isBusy()) return false;
      setSending(true);
      try {
        const attachmentIds = pendingAttachments.map((item) => item.id);
        const result = await sendFlight.run(() =>
          createMessage(token, conversationId, {
            body: draft.trim(),
            ...(attachmentIds.length ? { attachment_ids: attachmentIds } : {}),
          }),
        );
        if (result.status === "busy") {
          return false;
        }
        if (result.status === "error") {
          throw result.error;
        }
        setPendingAttachments([]);
        appendMessage(result.value);
        return true;
      } catch (e) {
        console.error("[ConversationDetailScreen] Failed to send message:", e);
        Alert.alert("发送失败", "消息未能发送，请稍后再试。");
        return false;
      } finally {
        setSending(false);
      }
    },
    [token, conversationId, appendMessage, pendingAttachments, sendFlight],
  );

  const handlePickAttachment = useCallback(async () => {
    if (!token) return;
    if (!hasNativeAttachmentPicker()) {
      Alert.alert(
        "暂不支持",
        "当前客户端未安装文件选择组件（expo-document-picker），请在 Web 端发送附件。",
      );
      return;
    }
    const picked = await pickAttachmentFile();
    if (!picked) return;
    if (picked.size > MAX_ATTACHMENT_BYTES) {
      Alert.alert("文件过大", "附件大小不能超过 26MB，请压缩后重试。");
      return;
    }
    try {
      setUploadingAttachment(true);
      const attachment = await uploadConversationAttachment(
        token,
        conversationId,
        picked,
      );
      setPendingAttachments((previous) => [...previous, attachment]);
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to upload attachment:",
        error,
      );
      Alert.alert("上传失败", "附件上传失败，请稍后再试。");
    } finally {
      setUploadingAttachment(false);
    }
  }, [token, conversationId]);

  const handleRemovePendingAttachment = useCallback((attachmentId: number) => {
    setPendingAttachments((previous) =>
      previous.filter((item) => item.id !== attachmentId),
    );
  }, []);

  const handleDownloadAttachment = useCallback(
    async (attachment: AttachmentRecord) => {
      if (!token) return;
      try {
        const source = buildAttachmentDownloadSource(token, attachment.id);
        const result = await fileDownloadAdapter.download(
          source,
          attachment.file_name,
        );
        await fileDownloadAdapter.open(result);
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Failed to download attachment:",
          error,
        );
        Alert.alert("下载失败", "附件下载失败，请稍后再试。");
      }
    },
    [token],
  );

  const handleOpenActionMenu = useCallback((message: MessageRecord) => {
    setActionMenuMessage(message);
  }, []);

  const handleCloseActionMenu = useCallback(() => {
    setActionMenuMessage(null);
  }, []);

  const handleStartEditMessage = useCallback((message: MessageRecord) => {
    setActionMenuMessage(null);
    setEditingMessage(message);
    setEditDraft(message.body);
  }, []);

  const handleCloseEditMessage = useCallback(() => {
    setEditingMessage(null);
    setEditDraft("");
  }, []);

  const handleSaveEditMessage = useCallback(async () => {
    if (!token || !editingMessage || !editDraft.trim()) return;
    try {
      setSavingEdit(true);
      const updated = await updateMessage(
        token,
        conversationId,
        editingMessage.id,
        { body: editDraft.trim() },
      );
      mergeMessage(updated);
      setEditingMessage(null);
      setEditDraft("");
    } catch (error) {
      console.error(
        "[ConversationDetailScreen] Failed to update message:",
        error,
      );
      Alert.alert("编辑失败", "消息未能保存，请稍后再试。");
    } finally {
      setSavingEdit(false);
    }
  }, [token, conversationId, editingMessage, editDraft, mergeMessage]);

  const handleRecallMessage = useCallback(
    async (message: MessageRecord) => {
      if (!token) return;
      setActionMenuMessage(null);
      try {
        const updated = await recallMessage(
          token,
          conversationId,
          message.id,
        );
        mergeMessage(updated);
      } catch (error) {
        const recallError = error as RecallMessageError;
        if (recallError?.kind === "window-expired") {
          Alert.alert("无法撤回", "已超过可撤回时限，可改用「删除」。");
          return;
        }
        if (recallError?.kind === "forbidden") {
          Alert.alert("无法撤回", "没有权限撤回这条消息。");
          return;
        }
        console.error(
          "[ConversationDetailScreen] Failed to recall message:",
          error,
        );
        Alert.alert(
          "撤回失败",
          recallError?.kind === "error" ? recallError.message : "请稍后再试。",
        );
      }
    },
    [token, conversationId, mergeMessage],
  );

  const handleDeleteMessage = useCallback(
    async (message: MessageRecord) => {
      if (!token) return;
      setActionMenuMessage(null);
      try {
        const updated = await deleteMessage(
          token,
          conversationId,
          message.id,
        );
        mergeMessage(updated);
      } catch (error) {
        console.error(
          "[ConversationDetailScreen] Failed to delete message:",
          error,
        );
        Alert.alert("删除失败", "消息未能删除，请稍后再试。");
      }
    },
    [token, conversationId, mergeMessage],
  );

  return {
    sending,
    pendingAttachments,
    uploadingAttachment,
    actionMenuMessage,
    editingMessage,
    editDraft,
    savingEdit,
    setEditDraft,
    handleSend,
    handlePickAttachment,
    handleRemovePendingAttachment,
    handleDownloadAttachment,
    handleOpenActionMenu,
    handleCloseActionMenu,
    handleStartEditMessage,
    handleCloseEditMessage,
    handleSaveEditMessage,
    handleRecallMessage,
    handleDeleteMessage,
  };
}
