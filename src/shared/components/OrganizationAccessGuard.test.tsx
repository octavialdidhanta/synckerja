import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationAccessGuard } from "@/shared/components/OrganizationAccessGuard";

type CentralState = {
  user: { id: string } | null;
  organizationAccessState: string;
  centralProfileHydrated: boolean;
  loading: boolean;
};

let central: CentralState;

vi.mock("@/shared/auth/contexts/CentralizedUserDataContext", () => ({
  useCentralizedUserData: () => central,
}));

vi.mock("@/pos-mobile/0-auth/lib/posAuthSurface", () => ({
  shouldUsePosLoginRedirect: () => false,
}));

vi.mock("@/pos-mobile/0-auth/layout/PosAuthSurfaceLoading", () => ({
  PosAuthSurfaceLoading: () => null,
}));

function renderGuard() {
  return render(
    <MemoryRouter initialEntries={["/home"]}>
      <OrganizationAccessGuard>
        <div>page content</div>
      </OrganizationAccessGuard>
    </MemoryRouter>,
  );
}

const ready: CentralState = {
  user: { id: "user-1" },
  organizationAccessState: "ready",
  centralProfileHydrated: true,
  loading: false,
};

describe("OrganizationAccessGuard", () => {
  beforeEach(() => {
    central = { ...ready };
  });

  it("shows the loading shell before the first ready state", () => {
    central = { ...ready, centralProfileHydrated: false, loading: true, organizationAccessState: "loading" };
    renderGuard();
    expect(screen.queryByText("page content")).toBeNull();
    expect(screen.getByLabelText("Loading organization")).toBeTruthy();
  });

  it("keeps pages mounted while user data refreshes after an organization switch", () => {
    const { rerender } = renderGuard();
    expect(screen.getByText("page content")).toBeTruthy();

    central = { ...ready, centralProfileHydrated: false, loading: true };
    rerender(
      <MemoryRouter initialEntries={["/home"]}>
        <OrganizationAccessGuard>
          <div>page content</div>
        </OrganizationAccessGuard>
      </MemoryRouter>,
    );
    expect(screen.getByText("page content")).toBeTruthy();
    expect(screen.queryByLabelText("Loading organization")).toBeNull();
  });

  it("still blocks when the organization is being recovered", () => {
    const { rerender } = renderGuard();
    central = { ...ready, organizationAccessState: "orphan_recovering" };
    rerender(
      <MemoryRouter initialEntries={["/home"]}>
        <OrganizationAccessGuard>
          <div>page content</div>
        </OrganizationAccessGuard>
      </MemoryRouter>,
    );
    expect(screen.queryByText("page content")).toBeNull();
  });
});
