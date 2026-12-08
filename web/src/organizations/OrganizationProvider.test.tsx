import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getOrganizationId, setOrganizationId } from "@/api/http";
import * as identity from "@/api/identity";
import { AuthContext, type AuthContextValue } from "@/auth/AuthContext";
import { useOrganization } from "@/organizations/OrganizationContext";
import { OrganizationProvider } from "@/organizations/OrganizationProvider";

vi.mock("@/api/identity", () => ({
  listOrganizations: vi.fn(),
  switchOrganization: vi.fn(),
  createOrganization: vi.fn(),
}));

const orgA: identity.Organization = { id: 1, name: "Alpha" } as identity.Organization;
const orgB: identity.Organization = { id: 2, name: "Beta" } as identity.Organization;

const authValue: AuthContextValue = {
  status: "authenticated",
  user: { id: 1, email: "a@example.com", display_name: "A" } as identity.User,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
};

function OrgProbe() {
  const { organizations, activeOrganization, error, select, create, retry } = useOrganization();
  return (
    <div>
      <span data-testid="count">{organizations.length}</span>
      <span data-testid="active">{activeOrganization?.name ?? "none"}</span>
      <span data-testid="error">{error?.message ?? ""}</span>
      <button type="button" onClick={() => void select(2)}>
        switch-beta
      </button>
      <button type="button" onClick={() => void create("Gamma")}>
        create-gamma
      </button>
      <button type="button" onClick={() => retry()}>
        retry
      </button>
    </div>
  );
}

function renderWithOrg() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <OrganizationProvider>
          <OrgProbe />
        </OrganizationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  setOrganizationId(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("OrganizationProvider", () => {
  it("throws when useOrganization is called outside provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<OrgProbe />)).toThrow("useOrganization must be used inside OrganizationProvider");
    spy.mockRestore();
  });

  it("loads organizations, switches active org, and creates new orgs", async () => {
    vi.mocked(identity.listOrganizations).mockResolvedValue([orgA, orgB]);
    vi.mocked(identity.switchOrganization).mockResolvedValue(orgB);
    vi.mocked(identity.createOrganization).mockResolvedValue({ id: 3, name: "Gamma" } as identity.Organization);

    renderWithOrg();

    await waitFor(() => expect(screen.getByTestId("active")).toHaveTextContent("Alpha"));
    expect(screen.getByTestId("count")).toHaveTextContent("2");
    expect(getOrganizationId()).toBe(1);

    await act(async () => {
      screen.getByText("switch-beta").click();
    });
    expect(identity.switchOrganization).toHaveBeenCalledWith(2);
    await waitFor(() => expect(screen.getByTestId("active")).toHaveTextContent("Beta"));
    expect(getOrganizationId()).toBe(2);

    await act(async () => {
      screen.getByText("create-gamma").click();
    });
    expect(identity.createOrganization).toHaveBeenCalledWith("Gamma");
    await waitFor(() => expect(screen.getByTestId("active")).toHaveTextContent("Gamma"));
    expect(screen.getByTestId("count")).toHaveTextContent("3");
  });

  it("surfaces load failures and supports retry", async () => {
    vi.mocked(identity.listOrganizations)
      .mockRejectedValueOnce(new Error("org service down"))
      .mockResolvedValueOnce([orgA]);

    renderWithOrg();

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("org service down"));
    await act(async () => {
      screen.getByText("retry").click();
    });
    await waitFor(() => expect(screen.getByTestId("active")).toHaveTextContent("Alpha"));
    expect(screen.getByTestId("error")).toHaveTextContent("");
  });
});
