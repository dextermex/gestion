// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TenantProfileForm, { type ProfileLabels } from "@/components/gestion/TenantProfileForm";

/**
 * "Mon compte" for an account opened with a phone number: the address it gave
 * at sign-up and has not confirmed yet is shown in its field, with the way to
 * confirm it. The field used to be empty, as if no address had ever been
 * given, and three of the last four finished sign-ups were in that state.
 */
const auth = vi.hoisted(() => ({ updateUser: vi.fn(), verifyOtp: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ getSupabase: () => ({ auth }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const labels = new Proxy({} as ProfileLabels, { get: (_target, key) => (key === "emailCodeSent" ? "A code was sent to {email}." : String(key)) });
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const emailField = () => host.querySelector<HTMLInputElement>('[data-profile-channel="email"] input[type="email"]');
const person = { firstName: "Georges", lastName: "Decker", phone: "+352621492315" };

it("shows the address awaiting confirmation in its field, says so, and sends a new code when the card is saved", async () => {
  auth.updateUser.mockResolvedValue({ error: null });
  await act(async () => root.render(<TenantProfileForm account={{ ...person, email: "", pendingEmail: "georges@example.lu" }} canNotify={false} labels={labels} sampleNote={null} endpoint="/api/compte" />));
  expect(emailField()?.value).toBe("georges@example.lu");
  expect(host.querySelector("[data-email-waiting]")?.textContent).toBe("emailWaiting");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  // The account system is asked for that address again: a fresh code goes out, the earlier one stops working.
  expect(auth.updateUser).toHaveBeenCalledTimes(1);
  expect(auth.updateUser).toHaveBeenCalledWith({ email: "georges@example.lu" });
  expect(host.querySelector('[data-profile-channel="email"] [role="status"]')?.textContent).toBe("A code was sent to georges@example.lu.");
  // The code is asked for: the reminder has done its work.
  expect(host.querySelector("[data-email-waiting]")).toBeNull();
});

it("says nothing of the kind for a confirmed address, or for an account that gave none", async () => {
  await act(async () => root.render(<TenantProfileForm account={{ ...person, email: "georges@example.lu", pendingEmail: null }} canNotify={false} labels={labels} sampleNote={null} />));
  expect(emailField()?.value).toBe("georges@example.lu");
  expect(host.querySelector("[data-email-waiting]")).toBeNull();
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<TenantProfileForm account={{ ...person, email: "" }} canNotify={false} labels={labels} sampleNote={null} />));
  expect(emailField()?.value).toBe("");
  expect(host.querySelector("[data-email-waiting]")).toBeNull();
});
