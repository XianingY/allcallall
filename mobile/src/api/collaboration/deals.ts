import { createApiClient } from "../client";
import type {
  CreateDealPayload,
  DealActivityRecord,
  DealPage,
  DealRecord,
  PageRequest,
  PipelineRecord,
} from "./types";

export const listPipelines = async (token: string) => {
  const api = createApiClient(token);
  const response = await api.get<{ pipelines: PipelineRecord[] }>("/pipelines");
  return response.data.pipelines;
};

export const listDeals = async (token: string, page?: PageRequest) => {
  const api = createApiClient(token);
  const response = await api.get<DealPage>("/deals", {
    params: {
      ...(page?.limit !== undefined ? { limit: page.limit } : {}),
      ...(page?.offset !== undefined ? { offset: page.offset } : {}),
    },
  });
  return response.data;
};

export const createDeal = async (token: string, payload: CreateDealPayload) => {
  const api = createApiClient(token);
  const response = await api.post<{ deal: DealRecord }>("/deals", payload);
  return response.data.deal;
};

export const fetchDeal = async (token: string, dealId: number) => {
  const api = createApiClient(token);
  const response = await api.get<{ deal: DealRecord }>(`/deals/${dealId}`);
  return response.data.deal;
};

export const updateDeal = async (
  token: string,
  dealId: number,
  payload: Partial<CreateDealPayload> & { status?: string },
) => {
  const api = createApiClient(token);
  const response = await api.patch<{ deal: DealRecord }>(
    `/deals/${dealId}`,
    payload,
  );
  return response.data.deal;
};

export const addDealContact = async (
  token: string,
  dealId: number,
  contactId: number,
) => {
  const api = createApiClient(token);
  await api.post(`/deals/${dealId}/contacts`, { contact_id: contactId });
};

export const listDealActivities = async (token: string, dealId: number) => {
  const api = createApiClient(token);
  const response = await api.get<{ activities: DealActivityRecord[] }>(
    `/deals/${dealId}/activities`,
  );
  return response.data.activities;
};
