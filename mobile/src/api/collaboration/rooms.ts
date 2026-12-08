import { createApiClient } from "../client";
import type {
  CreateRoomPayload,
  RecordingRecord,
  RoomIceCandidatePayload,
  RoomMediaStatePayload,
  RoomOfferAnswer,
  RoomRecord,
} from "./types";

export const listRooms = async (token: string) => {
  const api = createApiClient(token);
  const response = await api.get<{ rooms: RoomRecord[] }>("/rooms");
  return response.data.rooms;
};

export const createRoom = async (token: string, payload: CreateRoomPayload) => {
  const api = createApiClient(token);
  const response = await api.post<{ room: RoomRecord }>("/rooms", payload);
  return response.data.room;
};

export const createConversationRoom = async (
  token: string,
  conversationId: number,
  title?: string,
) => {
  const api = createApiClient(token);
  const response = await api.post<{ room: RoomRecord }>(
    `/conversations/${conversationId}/rooms`,
    title ? { title } : {},
  );
  return response.data.room;
};

export const fetchRoomState = async (token: string, roomId: number) => {
  const api = createApiClient(token);
  const response = await api.get<{ room: RoomRecord }>(
    `/rooms/${roomId}/state`,
  );
  return response.data.room;
};

export const joinRoom = async (token: string, roomId: number) => {
  const api = createApiClient(token);
  const response = await api.post<{ room: RoomRecord }>(
    `/rooms/${roomId}/join`,
  );
  return response.data.room;
};

export const sendRoomOffer = async (
  token: string,
  roomId: number,
  sdp: string,
) => {
  const api = createApiClient(token);
  const response = await api.post<{
    room: RoomRecord;
    answer: RoomOfferAnswer;
  }>(`/rooms/${roomId}/offer`, { sdp });
  return response.data;
};

export const addRoomIceCandidate = async (
  token: string,
  roomId: number,
  payload: RoomIceCandidatePayload,
) => {
  const api = createApiClient(token);
  await api.post(`/rooms/${roomId}/ice`, payload);
};

export const updateRoomMediaState = async (
  token: string,
  roomId: number,
  payload: RoomMediaStatePayload,
) => {
  const api = createApiClient(token);
  await api.post(`/rooms/${roomId}/media`, payload);
};

export const leaveRoom = async (token: string, roomId: number) => {
  const api = createApiClient(token);
  const response = await api.post<{ room: RoomRecord }>(
    `/rooms/${roomId}/leave`,
  );
  return response.data.room;
};

export const startRoomRecording = async (token: string, roomId: number) => {
  const api = createApiClient(token);
  const response = await api.post<{ recording: RecordingRecord }>(
    `/rooms/${roomId}/recording/start`,
  );
  return response.data.recording;
};

export const stopRoomRecording = async (token: string, roomId: number) => {
  const api = createApiClient(token);
  const response = await api.post<{ recording: RecordingRecord }>(
    `/rooms/${roomId}/recording/stop`,
  );
  return response.data.recording;
};
