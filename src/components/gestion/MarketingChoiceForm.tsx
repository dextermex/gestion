"use client";

import { useState } from "react";

export interface MarketingChoiceLabels {
  body: string;
  email: string;
  sms: string;
  saved: string;
  failed: string;
  always: string;
}

/**
 * Morada's tips and offers, by e-mail and by SMS, each a box of its own:
 * ticking or unticking saves at once, and the line under them says what was
 * kept. The messages about the account itself are not a choice and say so.
 */
export default function MarketingChoiceForm({ initial, labels }: { initial: { email: boolean; sms: boolean }; labels: MarketingChoiceLabels }) {
  const [choice, setChoice] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const change = async (next: { email: boolean; sms: boolean }) => {
    const before = choice;
    setChoice(next);
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/compte/communications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
      if (!res.ok) throw new Error("refused");
      setNote({ kind: "ok", text: labels.saved });
    } catch {
      // What the screen shows is what is recorded: the box goes back.
      setChoice(before);
      setNote({ kind: "error", text: labels.failed });
    } finally {
      setBusy(false);
    }
  };

  const row = "flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-ink";
  const box = "size-5 shrink-0 accent-brand-700";
  return (
    <div>
      <p className="text-sm leading-relaxed text-ink-soft">{labels.body}</p>
      <div className="mt-3 space-y-1">
        <label className={row}>
          <input type="checkbox" className={box} checked={choice.email} disabled={busy} onChange={(e) => void change({ ...choice, email: e.target.checked })} />
          {labels.email}
        </label>
        <label className={row}>
          <input type="checkbox" className={box} checked={choice.sms} disabled={busy} onChange={(e) => void change({ ...choice, sms: e.target.checked })} />
          {labels.sms}
        </label>
      </div>
      <p role="status" className={`mt-2 min-h-5 text-xs ${note?.kind === "error" ? "text-red-700" : "text-emerald-800"}`}>{note?.text ?? ""}</p>
      <p className="mt-1 text-xs leading-relaxed text-ink-soft">{labels.always}</p>
    </div>
  );
}
