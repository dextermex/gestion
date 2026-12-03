import { describe, expect, it } from "vitest";
import { accountContact, accountLabel, readablePhone, spaceName } from "@/lib/account-label";

/**
 * An account opened with a phone number used to be named by its bare digits
 * ("signed in as 352621492315"), or by nothing at all where a page printed the
 * address alone. It is named by its person, then by what it signs in with.
 */
describe("how an account is named on screen", () => {
  it("writes a phone number the way a person reads it, from the digits the account system holds", () => {
    // The spaces inside a number do not break: it is never cut in two at the end of a line.
    expect(readablePhone("352621492315")).toBe("+352\u00a0621\u00a0492\u00a0315");
    expect(readablePhone("352621492315")).not.toContain(" ");
    expect(readablePhone("+33612345678")).toBe("+33\u00a06\u00a012\u00a034\u00a056\u00a078");
    // Digits that are no number are shown as they are, with their plus: never dropped, never guessed.
    expect(readablePhone("12")).toBe("+12");
    expect(readablePhone("")).toBe("");
    expect(readablePhone(null)).toBe("");
  });

  it("names the account by what it signs in with: the confirmed address, else the number, else the address awaiting confirmation", () => {
    expect(accountContact({ email: "georges@example.lu", phone: "352621492315" })).toBe("georges@example.lu");
    expect(accountContact({ email: "", phone: "352621492315", pendingEmail: "georges@example.lu" })).toBe("+352\u00a0621\u00a0492\u00a0315");
    expect(accountContact({ email: null, phone: null, pendingEmail: "georges@example.lu" })).toBe("georges@example.lu");
    expect(accountContact({})).toBe("");
  });

  it("puts the person first, joined with a middot, and never prints the bare digits", () => {
    const label = accountLabel({ firstName: "Georges", lastName: "Decker", email: "", phone: "352621492315" });
    expect(label).toBe("Georges Decker \u00b7 +352\u00a0621\u00a0492\u00a0315");
    expect(label).not.toContain("352621492315");
    expect(accountLabel({ firstName: " ", lastName: "", phone: "352621492315" })).toBe("+352\u00a0621\u00a0492\u00a0315");
    expect(accountLabel({ firstName: "Georges", lastName: "Decker" })).toBe("Georges Decker");
    expect(accountLabel({ firstName: "Nadine", email: "nadine@example.lu", phone: "352621000000" })).toBe("Nadine \u00b7 nadine@example.lu");
  });
});

describe("the name a space is shown under", () => {
  it("is the person's when the stored name is the owner's own phone number, however it was written", () => {
    for (const stored of ["+352621492315", "352621492315", "+352 621 492 315", "+352\u00a0621\u00a0492\u00a0315", "(+352) 621-492-315"]) {
      expect(spaceName(stored, "352621492315", "Georges Decker"), stored).toBe("Georges Decker");
    }
  });

  it("is the stored one otherwise: a real name, a name with digits in it, somebody else's number, or no person to name it after", () => {
    expect(spaceName("Cabinet Reuter", "352621492315", "Georges Decker")).toBe("Cabinet Reuter");
    expect(spaceName("Immo 2000", "352621492315", "Georges Decker")).toBe("Immo 2000");
    expect(spaceName("Résidence 352621492315", "352621492315", "Georges Decker")).toBe("Résidence 352621492315");
    expect(spaceName("+352691000000", "352621492315", "Georges Decker")).toBe("+352691000000");
    expect(spaceName("+352621492315", "352621492315", "  ")).toBe("+352621492315");
    expect(spaceName("+352621492315", null, "Georges Decker")).toBe("+352621492315");
    expect(spaceName("12", "12", "Georges Decker")).toBe("12");
  });
});
