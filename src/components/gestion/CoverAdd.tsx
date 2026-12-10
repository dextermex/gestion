"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/pro/icons";
import { ApiProblemNote, useApiProblems } from "@/components/gestion/ApiErrors";
import type { ApiProblem } from "@/lib/api-errors";
import { COVER_PHOTO_MAX_MB, shrinkPhoto } from "@/lib/photo";

/**
 * "Ajouter une photo", on the drawn cover of a property or a lot.
 *
 * The drawing tells two properties apart; a photograph says which one it is.
 * So the frame itself offers the photograph: one tap opens the device's
 * picker, the picture is brought down to size in the browser (lib/photo.ts)
 * and goes to the same route as Modifier, Photos. Replacing or removing a
 * photograph stays in that menu; this control exists only while the frame
 * shows the drawing. A refusal is said under the button, in words.
 */
export interface CoverAddLabels {
  add: string;
  sending: string;
  failed: string;
}

export default function CoverAdd({ propertyId, unitId, labels }: { propertyId: string; unitId?: string; labels: CoverAddLabels }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const problems = useApiProblems();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  const send = async (picked: File) => {
    setBusy(true);
    setProblem(null);
    try {
      const file = await shrinkPhoto(picked);
      const body = new FormData();
      body.append("file", file);
      body.append("propertyId", propertyId);
      if (unitId) body.append("unitId", unitId);
      const res = await fetch("/api/biens/photo", { method: "POST", body });
      if (res.ok) {
        router.refresh();
        return;
      }
      setProblem(await problems.read(res, { keepsInput: true, fallback: labels.failed, maxMb: COVER_PHOTO_MAX_MB }));
    } catch {
      setProblem(problems.network({ fallback: labels.failed }));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="cover-add" data-cover-add>
      <label className={`cover-add-button tactile ${busy ? "pointer-events-none opacity-70" : "cursor-pointer"}`}>
        <Icon name="camera" size={16} />
        <span aria-live="polite">{busy ? labels.sending : labels.add}</span>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void send(f);
          }}
        />
      </label>
      {problem && (
        <div className="cover-add-problem">
          <ApiProblemNote problem={problem} />
        </div>
      )}
    </div>
  );
}
