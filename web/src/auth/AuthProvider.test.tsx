import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as identity from "@/api/identity";
import { createAuthBridge } from "@/api/queryClient";
import { useAuth } from "@/auth/AuthContext";
import { AuthProvider } from "@/auth/AuthProvider";
import { AnonymousRoute, ProtectedRoute } from "@/auth/ProtectedRoute";

vi.mock("@/api/identity", () => ({
  restoreSession: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  logoutAll: vi.fn(),
}));

const sampleUser: identity.User = {
  id: 7,
  email: "alice@example.com",
  display_name: "Alice",
} as identity.User;

function AuthProbe() {
  const { status, user, login, logout } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="email">{user?.email ?? "none"}</span>
      <button type="button" onClick={() => void login("alice@example.com", "pw")}>
        do-login
      </button>
      <button type="button" onClick={() => void logout(false)}>
        do-logout
      </button>
      <button type="button" onClick={() => void logout(true)}>
        do-logout-all
      </button>
    </div>
  );
}

function renderWithAuth(initialPath = "/private", authBridge = createAuthBridge()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider authBridge={authBridge}>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route element={<AnonymousRoute />}>
              <Route path="/login" element={<div data-testid="login-screen">login</div>} />
            </Route>
            <Route element={<ProtectedRoute />}>
              <Route path="/private" element={<AuthProbe />} />
              <Route path="/inbox" element={<div data-testid="inbox-screen">inbox</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AuthProvider and route guards", () => {
  it("throws when useAuth is called outside AuthProvider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<AuthProbe />)).toThrow("useAuth must be used inside AuthProvider");
    spy.mockRestore();
  });

  it("restores an authenticated session and supports logout and logoutAll", async () => {
    vi.mocked(identity.restoreSession).mockResolvedValue({ access_token: "tok", user: sampleUser });
    vi.mocked(identity.logout).mockResolvedValue(undefined);
    vi.mocked(identity.logoutAll).mockResolvedValue(undefined);

    const bridge = createAuthBridge();
    renderWithAuth("/private", bridge);

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));
    expect(screen.getByTestId("email")).toHaveTextContent("alice@example.com");

    await act(async () => {
      await bridge.endSession();
    });
    expect(identity.logout).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId("login-screen")).toBeInTheDocument());
  });

  it("redirects anonymous users from ProtectedRoute to /login", async () => {
    vi.mocked(identity.restoreSession).mockRejectedValue(new Error("no session"));

    renderWithAuth("/private");
    await waitFor(() => expect(screen.getByTestId("login-screen")).toBeInTheDocument());
  });

  it("redirects authenticated users from AnonymousRoute to /inbox", async () => {
    vi.mocked(identity.restoreSession).mockResolvedValue({ access_token: "tok", user: sampleUser });

    renderWithAuth("/login");
    await waitFor(() => expect(screen.getByTestId("inbox-screen")).toBeInTheDocument());
  });

  it("authenticates on login and clears state on logoutAll", async () => {
    vi.mocked(identity.restoreSession).mockRejectedValue(new Error("anonymous"));
    vi.mocked(identity.login).mockResolvedValue({ access_token: "tok2", user: sampleUser });
    vi.mocked(identity.logoutAll).mockResolvedValue(undefined);

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("anonymous"));
    await act(async () => {
      screen.getByText("do-login").click();
    });
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));

    await act(async () => {
      screen.getByText("do-logout-all").click();
    });
    expect(identity.logoutAll).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("anonymous"));
  });
});
