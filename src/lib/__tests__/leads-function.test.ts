import { describe, expect, it } from "vitest";
import { alertText, companyDomain, emailDomain, leadFrom } from "../../../supabase/shared/functions/leads/logic";

/**
 * The `leads` Edge Function's own rules (supabase/shared/functions/leads/logic.ts):
 * who the new landlord is, and what the team's alert says.
 */
const account = {
  email: "X.Dupont@Example-Immo.lu",
  phone: "352621123456",
  user_metadata: {
    first_name: "Xavier", last_name: "Dupont", preferred_language: "fr",
    morada_signup: { role: "landlord", stage: "complete", preferences: { properties: "11+", challenge: "documents", involvement: "5" } },
    morada_mobile: { quiz: { units: "21-50" } },
  },
};

describe("an address's domain", () => {
  it("reads the domain, and tells an organisation's from a free mail service", () => {
    expect(emailDomain("X.Dupont@Example-Immo.lu")).toBe("example-immo.lu");
    expect(companyDomain("x.dupont@example-immo.lu")).toBe("example-immo.lu");
    for (const free of ["a@gmail.com", "a@icloud.com", "a@pt.lu", "a@outlook.fr"]) expect(companyDomain(free)).toBeNull();
    for (const none of ["", null, undefined, "no-at-sign", "a@b", "a@@b.lu"]) expect(emailDomain(none)).toBeNull();
  });
});

describe("the lead read from an account", () => {
  it("takes what the sign-up recorded, the app's finer lots bracket first", () => {
    expect(leadFrom(account)).toEqual({ name: "Xavier Dupont", email: "X.Dupont@Example-Immo.lu", phone: "+352621123456", language: "fr", role: "landlord", lots: "21-50", challenge: "documents", hours: "5" });
  });
  it("stands on an account that recorded nothing, and keeps typed text on one line", () => {
    expect(leadFrom({})).toEqual({ name: "", email: "", phone: "", language: "", role: "", lots: "", challenge: "", hours: "" });
    expect(leadFrom({ user_metadata: { first_name: "A\nB", morada_signup: "x", morada_mobile: [] } }).name).toBe("A B");
  });
});

describe("the team's alert", () => {
  it("says the domain, the size and the difficulty, and no contact detail unless asked", () => {
    const quiet = alertText(leadFrom(account), { contact: false });
    expect(quiet).toContain("Company domain: example-immo.lu");
    expect(quiet).toContain("Lots: 21-50 · Main difficulty: documents · Time: 5 h a month · Language: fr");
    expect(quiet).not.toContain("Xavier");
    expect(quiet).not.toContain("352621123456");
    expect(quiet).not.toContain("X.Dupont@");
    const full = alertText(leadFrom(account), { contact: true });
    expect(full).toContain("Xavier Dupont\nX.Dupont@Example-Immo.lu\n+352621123456");
  });
  it("says so when the address is a personal one or missing", () => {
    expect(alertText(leadFrom({ ...account, email: "x@gmail.com" }), { contact: false })).toContain("Personal e-mail address");
    expect(alertText(leadFrom({ ...account, email: "" }), { contact: false })).toContain("No e-mail address yet");
  });
});
