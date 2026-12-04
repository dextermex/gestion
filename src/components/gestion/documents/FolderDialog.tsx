"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Modal, Select } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { buttonClass } from "@/components/pro/button-class";
import { FOLDER_DEPTH, FOLDER_NAME_MAX, folderLines, folderRefusal, folderWithin, type Folder, type FolderRefusal } from "@/lib/documents/folders";
import { callJson } from "../call";

/**
 * A folder made, or the one on screen renamed, put elsewhere or taken out.
 * Two fields: its name, and what it sits inside. The rules are checked
 * here as the routes and the database check them, so a refusal is said
 * before anything is sent. Taking a folder out never takes a piece with it.
 */
export interface FolderLabels {
  newFolder: string;
  editFolder: string;
  name: string;
  inside: string;
  root: string;
  oneAtATime: string;
  create: string;
  save: string;
  close: string;
  remove: string;
  removeConfirm: string;
  removeNote: string;
  failed: string;
  outdated: string;
  errors: Record<FolderRefusal, string>;
}

const BACK = "/app/documents";

export default function FolderDialog({
  folders,
  folder = null,
  parentId = null,
  writable,
  sampleNote,
  labels,
  locale,
  variant = "button",
}: {
  folders: Folder[];
  /** The folder being changed; none for a new one. */
  folder?: Folder | null;
  /** Where a new folder is offered first: the folder on screen. */
  parentId?: string | null;
  writable: boolean;
  sampleNote: string | null;
  labels: FolderLabels;
  locale: string;
  /** A button of the page's head, a tile among the folders, or the quiet action of a folder's own line. */
  variant?: "button" | "tile" | "quiet";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(folder?.name ?? "");
  const [inside, setInside] = useState<string>(folder ? (folder.parentId ?? "") : (parentId ?? ""));
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const own = folder ? folderWithin(folders, folder.id) : new Set<string>();
  // Where the folder may sit: never inside itself, never so deep that a level is lost.
  const places = folderLines(folders, locale).filter((f) => !own.has(f.id) && f.depth < FOLDER_DEPTH);

  const show = () => {
    setName(folder?.name ?? "");
    setInside(folder ? (folder.parentId ?? "") : (parentId ?? ""));
    setProblem(null);
    setConfirming(false);
    setOpen(true);
  };

  const refusal = folderRefusal(folders, { id: folder?.id ?? null, name, parentId: inside || null });
  const unchanged = folder !== null && name.trim() === folder.name && (inside || null) === folder.parentId;

  const answer = (status: number, payload: Record<string, unknown>) => {
    const code = typeof payload.error === "string" ? payload.error : "";
    if (code in labels.errors) return labels.errors[code as FolderRefusal];
    return status === 503 ? labels.outdated : labels.failed;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProblem(null);
    if (refusal) {
      setProblem(labels.errors[refusal]);
      return;
    }
    if (!writable) {
      setProblem(sampleNote);
      return;
    }
    setBusy(true);
    try {
      const body = { name, parentId: inside || null };
      const res = folder ? await callJson(`/api/documents/dossiers/${encodeURIComponent(folder.id)}`, "PATCH", body, BACK) : await callJson("/api/documents/dossiers", "POST", body, BACK);
      if (!res) return;
      if (res.ok) {
        setOpen(false);
        router.refresh();
      } else setProblem(answer(res.status, res.payload));
    } catch {
      setProblem(labels.failed);
    }
    setBusy(false);
  };

  const remove = async () => {
    if (!folder) return;
    setProblem(null);
    if (!writable) {
      setProblem(sampleNote);
      return;
    }
    setBusy(true);
    try {
      const res = await callJson(`/api/documents/dossiers/${encodeURIComponent(folder.id)}`, "DELETE", undefined, BACK);
      if (!res) return;
      if (res.ok) {
        setOpen(false);
        router.push(folder.parentId ? `/app/documents?dossier=${encodeURIComponent(folder.parentId)}` : "/app/documents");
        router.refresh();
      } else setProblem(answer(res.status, res.payload));
    } catch {
      setProblem(labels.failed);
    }
    setBusy(false);
  };

  const title = folder ? labels.editFolder : labels.newFolder;

  return (
    <>
      {variant === "tile" ? (
        <button type="button" className="doc-folder-tile doc-folder-new tactile" onClick={show} data-folder-new="tile">
          <span className="set-well set-well-quiet" aria-hidden>
            <Icon name="plus" size={18} />
          </span>
          <span className="doc-folder-name">{labels.newFolder}</span>
        </button>
      ) : variant === "quiet" ? (
        <button type="button" className="set-action tactile" onClick={show} data-folder-edit={folder?.id ?? ""}>
          <Icon name="edit" size={14} />
          {title}
        </button>
      ) : (
        <button type="button" className={buttonClass("secondary", "md")} onClick={show} data-folder-new="button">
          <Icon name="folder" size={16} />
          {labels.newFolder}
        </button>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={title} closeLabel={labels.close}>
        <form onSubmit={submit} className="doc-folder-form" data-folder-form={folder ? "edit" : "new"}>
          <Field label={labels.name}>
            <Input value={name} maxLength={FOLDER_NAME_MAX} onChange={(e) => setName(e.target.value)} autoComplete="off" name="folder-name" required />
          </Field>
          <div className="mt-3">
            <Field label={labels.inside}>
              <Select value={inside} onChange={(e) => setInside(e.target.value)} name="folder-inside">
                <option value="">{labels.root}</option>
                {places.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.path.join(" · ")}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="set-note mt-4">
            <Icon name="folder" size={14} />
            <span>{labels.oneAtATime}</span>
          </p>
          {problem && (
            <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
              {problem}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            {folder ? (
              confirming ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="danger" loading={busy} onClick={() => void remove()} data-folder-remove="confirm">
                    {labels.removeConfirm}
                  </Button>
                  <p className="text-xs text-ink-soft">{labels.removeNote}</p>
                </div>
              ) : (
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)} data-folder-remove="ask">
                  {labels.remove}
                </Button>
              )
            ) : (
              <span />
            )}
            <Button type="submit" loading={busy && !confirming} disabled={unchanged}>
              {folder ? labels.save : labels.create}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
