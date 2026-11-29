import { describe, expect, it, vi } from "vitest";
import { MARKETING_WORDING, recordChoice } from "./consent";

const table = (error: { code?: string } | null = null) => {
  const insert = vi.fn(async () => ({ error }));
  return { g: { from: vi.fn(() => ({ insert })) }, insert };
};

describe("recording a choice about Morada's tips and offers", () => {
  it("writes one row for the person, with the wording answered, the language and where it was answered", async () => {
    const { g, insert } = table();
    expect(await recordChoice(g, { userId: "u1", choice: { email: true, sms: false }, locale: "de", source: "web_account" })).toBe(true);
    expect(g.from).toHaveBeenCalledWith("marketing_consents");
    expect(insert).toHaveBeenCalledWith({ user_id: "u1", email: true, sms: false, wording: MARKETING_WORDING, locale: "de", source: "web_account" });
  });
  it("never throws: a refusal or a table not there yet leaves the person without marketing", async () => {
    expect(await recordChoice(table({ code: "42501" }).g, { userId: "u1", choice: { email: true, sms: true }, locale: "fr", source: "web_signup" })).toBe(false);
    expect(await recordChoice(table({ code: "PGRST205" }).g, { userId: "u1", choice: { email: true, sms: true }, locale: "fr", source: "web_signup" })).toBe(false);
    const broken = { from: () => { throw new Error("down"); } };
    expect(await recordChoice(broken, { userId: "u1", choice: { email: true, sms: true }, locale: "fr", source: "web_signup" })).toBe(false);
  });
});
