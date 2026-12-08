import { API_BASE_URL } from "../../config";
import { createApiClient, getActiveOrganizationHeader } from "../client";
import type {
  AttachmentFileInfo,
  AttachmentRecord,
  ConversationDetailRecord,
  ConversationNoteRecord,
  ConversationPage,
  ConversationRecord,
  CreateConversationPayload,
  CreateMessagePayload,
  MessagePage,
  MessageRecord,
  MessageSearchHit,
  PageRequest,
  RecallMessageError,
  UpdateConversationPayload,
  UpdateMessagePayload,
} from "./types";

export const listConversations = async (
  token: string,
  filter?: string,
  contactId?: number,
  page?: PageRequest,
) => {
  const api = createApiClient(token);
  const response = await api.get<ConversationPage>("/conversations", {
    params: {
      ...(filter ? { filter } : {}),
      ...(contactId ? { contact_id: contactId } : {}),
      ...(page?.limit !== undefined ? { limit: page.limit } : {}),
      ...(page?.offset !== undefined ? { offset: page.offset } : {}),
    },
  });
  return response.data;
};

export const fetchConversationDetail = async (
  token: string,
  conversationId: number,
) => {
  const api = createApiClient(token);
  const response = await api.get<{ conversation: ConversationDetailRecord }>(
    `/conversations/${conversationId}`,
  );
  return response.data.conversation;
};

export const createConversation = async (
  token: string,
  payload: CreateConversationPayload,
) => {
  const api = createApiClient(token);
  const response = await api.post<{ conversation: ConversationRecord }>(
    "/conversations",
    payload,
  );
  return response.data.conversation;
};

export const updateConversation = async (
  token: string,
  conversationId: number,
  payload: UpdateConversationPayload,
) => {
  const api = createApiClient(token);
  const response = await api.patch<{ conversation: ConversationRecord }>(
    `/conversations/${conversationId}`,
    payload,
  );
  return response.data.conversation;
};

export const listMessages = async (
  token: string,
  conversationId: number,
  cursor?: { beforeId?: number; afterId?: number; limit?: number },
) => {
  const api = createApiClient(token);
  const response = await api.get<MessagePage>(
    `/conversations/${conversationId}/messages`,
    {
      params: {
        ...(cursor?.beforeId !== undefined ? { before_id: cursor.beforeId } : {}),
        ...(cursor?.afterId !== undefined ? { after_id: cursor.afterId } : {}),
        ...(cursor?.limit !== undefined ? { limit: cursor.limit } : {}),
      },
    },
  );
  return response.data;
};

export const createMessage = async (
  token: string,
  conversationId: number,
  payload: CreateMessagePayload,
) => {
  const api = createApiClient(token);
  const response = await api.post<{ message: MessageRecord }>(
    `/conversations/${conversationId}/messages`,
    payload,
  );
  return response.data.message;
};

export const markConversationRead = async (
  token: string,
  conversationId: number,
) => {
  const api = createApiClient(token);
  await api.post(`/conversations/${conversationId}/read`);
};

export const updateMessage = async (
  token: string,
  conversationId: number,
  messageId: number,
  payload: UpdateMessagePayload,
) => {
  const api = createApiClient(token);
  const response = await api.patch<{ message: MessageRecord }>(
    `/conversations/${conversationId}/messages/${messageId}`,
    payload,
  );
  return response.data.message;
};

export const deleteMessage = async (
  token: string,
  conversationId: number,
  messageId: number,
) => {
  const api = createApiClient(token);
  const response = await api.delete<{ message: MessageRecord }>(
    `/conversations/${conversationId}/messages/${messageId}`,
  );
  return response.data.message;
};

const toRecallError = (error: unknown): RecallMessageError => {
  const data = (
    error as { response?: { data?: { code?: unknown; error?: unknown } } }
  )?.response?.data;
  if (data?.code === "MESSAGE_RECALL_WINDOW_EXPIRED") {
    return { kind: "window-expired" };
  }
  if (data?.code === "MESSAGE_RECALL_FORBIDDEN") {
    return { kind: "forbidden" };
  }
  if (typeof data?.error === "string" && data.error) {
    return { kind: "error", message: data.error };
  }
  return { kind: "error", message: "撤回失败，请稍后重试" };
};

export const recallMessage = async (
  token: string,
  conversationId: number,
  messageId: number,
): Promise<MessageRecord> => {
  const api = createApiClient(token);
  try {
    const response = await api.post<{ message: MessageRecord }>(
      `/conversations/${conversationId}/messages/${messageId}/recall`,
    );
    return response.data.message;
  } catch (error) {
    throw toRecallError(error);
  }
};

export const uploadConversationAttachment = async (
  token: string,
  conversationId: number,
  file: AttachmentFileInfo,
) => {
  const api = createApiClient(token);
  const form = new FormData();
  form.append(
    "file",
    file.blob ??
      ({
        uri: file.uri,
        name: file.name,
        type: file.type ?? "application/octet-stream",
      } as unknown as Blob),
  );
  const response = await api.post<{ attachment: AttachmentRecord }>(
    `/conversations/${conversationId}/attachments`,
    form,
    { headers: { "Content-Type": undefined as unknown as string } },
  );
  return response.data.attachment;
};

export const buildAttachmentDownloadSource = (
  token: string,
  attachmentId: number,
) => {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "*/*",
  };
  const organizationId = getActiveOrganizationHeader();
  if (organizationId) {
    headers["X-Organization-ID"] = String(organizationId);
  }
  return {
    fromUrl: `${API_BASE_URL}/attachments/${attachmentId}/download`,
    headers,
  };
};

export const listConversationNotes = async (
  token: string,
  conversationId: number,
) => {
  const api = createApiClient(token);
  const response = await api.get<{ notes: ConversationNoteRecord[] }>(
    `/conversations/${conversationId}/notes`,
  );
  return response.data.notes;
};

export const createConversationNote = async (
  token: string,
  conversationId: number,
  body: string,
) => {
  const api = createApiClient(token);
  const response = await api.post<{ note: ConversationNoteRecord }>(
    `/conversations/${conversationId}/notes`,
    { body },
  );
  return response.data.note;
};

/** Full-text search over message bodies. */
export const searchMessages = async (token: string, query: string) => {
  const api = createApiClient(token);
  const response = await api.get<{ results: MessageSearchHit[] }>("/search/messages", {
    params: { q: query },
  });
  return response.data.results;
};
