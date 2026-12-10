import type { FolderLabels } from "@/components/gestion/documents/FolderDialog";
import type { MatrixLabels } from "@/components/gestion/documents/DocumentMatrix";
import type { Dict } from "@/lib/i18n/fr";

/** The folder dialog's wording, from the active dictionary: the documents page and the matrix share it. */
export function folderLabels(d: Dict): FolderLabels {
  const t = d.documents;
  return {
    newFolder: t.folderNew,
    editFolder: t.folderEdit,
    name: t.folderName,
    inside: t.folderInside,
    root: t.folderRoot,
    oneAtATime: t.folderOneAtATime,
    create: t.folderCreate,
    save: d.common.save,
    close: d.common.close,
    remove: t.folderRemove,
    removeConfirm: t.folderRemoveConfirm,
    removeNote: t.folderRemoveNote,
    failed: t.folderFailed,
    outdated: t.folderOutdated,
    errors: { name: t.folderErrName, duplicate: t.folderErrDuplicate, parent: t.folderErrParent, inside_itself: t.folderErrInside, too_deep: t.folderErrDeep, too_many: t.folderErrMany },
  };
}

/** The matrix's wording, from the active dictionary. */
export function matrixLabels(d: Dict): MatrixLabels {
  const t = d.documents;
  return {
    colDocument: t.colDoc,
    colType: t.matrixColType,
    colFolder: t.folder,
    colRecord: t.matrixColRecord,
    folderNone: t.folderNone,
    recordNone: t.relatedNone,
    lockedType: t.lockedType,
    lockedRecord: t.lockedRecord,
    cellChange: t.cellChange,
    pickSearch: t.pickSearch,
    pickNone: t.pickNone,
    pickMore: t.pickMore,
    changesOne: t.matrixChangesOne,
    changesMany: t.matrixChangesMany,
    review: t.matrixReview,
    discard: t.matrixDiscard,
    reviewTitle: t.reviewTitle,
    reviewLead: t.reviewLead,
    reviewConfirm: t.reviewConfirm,
    reviewBefore: t.reviewBefore,
    reviewAfter: t.reviewAfter,
    reviewDrop: t.reviewDrop,
    reviewShareNote: t.reviewShareNote,
    savedOne: t.matrixSavedOne,
    savedMany: t.matrixSavedMany,
    refusedOne: t.matrixRefusedOne,
    refusedMany: t.matrixRefusedMany,
    failed: t.matrixFailed,
    refusals: { sealed: t.refusedSealed, produced: t.refusedProduced, in_use: t.refusedInUse, other: t.refusedOther },
    close: d.common.close,
  };
}
