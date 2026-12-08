import { createApiClient } from "../client";
import type { OrganizationPolicyRecord, OrganizationRecord } from "./types";

export const listOrganizations = async (token: string) => {
  const api = createApiClient(token);
  const response = await api.get<{ organizations: OrganizationRecord[] }>(
    "/organizations",
  );
  return response.data.organizations;
};

export const createOrganization = async (token: string, name: string) => {
  const api = createApiClient(token);
  const response = await api.post<{ organization: OrganizationRecord }>(
    "/organizations",
    { name },
  );
  return response.data.organization;
};

export const switchOrganization = async (
  token: string,
  organizationId: number,
) => {
  const api = createApiClient(token);
  const response = await api.post<{ organization: OrganizationRecord }>(
    `/organizations/${organizationId}/switch`,
  );
  return response.data.organization;
};

export const fetchOrganizationPolicy = async (
  token: string,
  organizationId: number,
) => {
  const api = createApiClient(token);
  const response = await api.get<{ policy: OrganizationPolicyRecord }>(
    `/organizations/${organizationId}/policy`,
  );
  return response.data.policy;
};

export const updateOrganizationPolicy = async (
  token: string,
  organizationId: number,
  payload: Pick<
    OrganizationPolicyRecord,
    "recording_mode" | "recording_storage_days" | "recording_export_allowed"
  >,
) => {
  const api = createApiClient(token);
  const response = await api.put<{ policy: OrganizationPolicyRecord }>(
    `/organizations/${organizationId}/policy`,
    payload,
  );
  return response.data.policy;
};
