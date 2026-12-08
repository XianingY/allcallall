import { API_BASE_URL } from "../../config";
import { createApiClient, getActiveOrganizationHeader } from "../client";
import type {
  PageRequest,
  RecordingPage,
  RecordingRecord,
  RecordingTranscriptPage,
  RecordingTranscriptionRecord,
} from "./types";

export const listRecordings = async (token: string, page?: PageRequest) => {
  const api = createApiClient(token);
  const response = await api.get<RecordingPage>("/recordings", {
    params: {
      ...(page?.limit !== undefined ? { limit: page.limit } : {}),
      ...(page?.offset !== undefined ? { offset: page.offset } : {}),
    },
  });
  return response.data;
};

export const fetchRecording = async (token: string, recordingId: number) => {
  const api = createApiClient(token);
  const response = await api.get<{ recording: RecordingRecord }>(
    `/recordings/${recordingId}`,
  );
  return response.data.recording;
};

export const fetchRecordingTranscript = async (
  token: string,
  recordingId: number,
  params?: { afterId?: number; limit?: number },
): Promise<RecordingTranscriptPage> => {
  const api = createApiClient(token);
  const response = await api.get<RecordingTranscriptPage>(
    `/recordings/${recordingId}/transcript`,
    {
      params: {
        after_id: params?.afterId,
        limit: params?.limit ?? 100,
      },
    },
  );
  return response.data;
};

export const retryRecordingTranscription = async (
  token: string,
  recordingId: number,
): Promise<RecordingTranscriptionRecord> => {
  const api = createApiClient(token);
  const response = await api.post<{ transcription: RecordingTranscriptionRecord }>(
    `/recordings/${recordingId}/transcription/retry`,
  );
  return response.data.transcription;
};

export const buildRecordingDownloadRequest = (
  token: string,
  recordingId: number,
  fileId: number,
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
    fromUrl: `${API_BASE_URL}/recordings/${recordingId}/files/${fileId}`,
    headers,
  };
};
