// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActivationDialog, { type ActivationDialogLabels, type InviteResult } from "@/components/gestion/ActivationDialog";
import { fr } from "@/lib/i18n/fr";

/**
 * The dialog the rental wizard opens once a rental is active
 * (components/gestion/ActivationDialog.tsx): how each tenant's invitation
 * went, and the way on to the rental.
 */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const labels: ActivationDialogLabels = {
  title: fr.location.activatedTitle,
  lead: fr.location.activatedLead,
  sent: fr.location.inviteSent,
  toShare: fr.location.inviteToShare,
  notSent: fr.location.inviteNotSent,
  mailed: fr.baux.portalMailed,
  notMailed: fr.baux.portalNotMailed,
  failed: fr.baux.portalFailed,
  copy: fr.baux.portalCopy,
  copied: fr.baux.portalCopied,
  openRental: fr.location.openRental,
  close: fr.common.close,
};
const mailed: InviteResult = { name: "Sophie Weber", email: "sophie@example.test", link: "https://app.example.test/invitation/aaa", mailed: true };
const linked: InviteResult = { name: "Marc Thill", email: "marc@example.test", link: "https://app.example.test/invitation/bbb", mailed: false };
const failed: InviteResult = { name: "Anna Kieffer", email: "anna@example.test", link: null, mailed: false };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const render = async (el: React.ReactElement) => {
  await act(async () => root.render(el));
};
// The dialog is portalled to the end of <body>: look for it in the document.
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string) => [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name);

describe("the dialog after a rental is activated", () => {
  it("stays shut until there is a result", async () => {
    await render(<ActivationDialog results={null} labels={labels} onOpenRental={() => {}} />);
    expect(dialog()).toBeNull();
  });

  it("says, tenant by tenant, whether the e-mail left, and hands over a link only when it did not", async () => {
    await render(<ActivationDialog results={[mailed, linked, failed]} labels={labels} onOpenRental={() => {}} />);
    expect(dialog()?.getAttribute("aria-label")).toBe("La location est active.");
    const rows = [...dialog()!.querySelectorAll<HTMLElement>("[data-invite]")];
    expect(rows.map((r) => r.getAttribute("data-invite"))).toEqual(["sent", "link", "failed"]);

    expect(rows[0]!.textContent).toContain("Envoyée");
    expect(rows[0]!.textContent).toContain("E-mail envoyé à sophie@example.test.");
    // A mailed invitation's link is the tenant's own: it is not shown to the owner again.
    expect(rows[0]!.querySelector("code")).toBeNull();

    expect(rows[1]!.textContent).toContain("Lien à transmettre");
    expect(rows[1]!.querySelector("code")?.textContent).toBe("https://app.example.test/invitation/bbb");

    expect(rows[2]!.textContent).toContain("Non envoyée");
    expect(rows[2]!.querySelector("code")).toBeNull();
  });

  it("copies the link and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await render(<ActivationDialog results={[linked]} labels={labels} onOpenRental={() => {}} />);
    await act(async () => button("Copier")!.click());
    expect(writeText).toHaveBeenCalledWith("https://app.example.test/invitation/bbb");
    expect(button("Copié !")).toBeTruthy();
  });

  it("opens the rental from its button and when it is closed", async () => {
    const open = vi.fn();
    await render(<ActivationDialog results={[mailed]} labels={labels} onOpenRental={open} />);
    await act(async () => button("Ouvrir la location")!.click());
    await act(async () => button("Fermer")!.click());
    expect(open).toHaveBeenCalledTimes(2);
  });
});
