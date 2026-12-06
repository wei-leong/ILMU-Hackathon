/**
 * Pure Daily Sheet draft state machine (no DOM dependencies):
 * - Cost Line consolidation matching the server's (category, trimmed note) merge key
 * - Local-first mid-flight rebase (`rebaseCostLinesAfterSave`) so typing during a save survives
 * - Background refresh protection (`loadKeepsDraft`)
 */

import { groupCostLines, normalizeCostLineNote } from "@/lib/cost-line-group";
import type { CostCategory } from "@/lib/vocab";

export interface CostLineItem {
  id?: number;
  ids?: number[];
  category: CostCategory;
  amountSen: number;
  note?: string | null;
  clientId?: string;
  amountInput?: string;
}

export function normalizeNote(note?: unknown): string {
  return normalizeCostLineNote(note) ?? "";
}

export function isOtherNoteMissing(category: CostCategory, note?: string | null): boolean {
  return category === "other" && normalizeNote(note) === "";
}

export function findMissingOtherNoteIndex(lines: Pick<CostLineItem, "category" | "note">[]): number {
  return lines.findIndex((line) => isOtherNoteMissing(line.category, line.note));
}

export function findZeroCostLineIndex(lines: Pick<CostLineItem, "amountSen">[]): number {
  return lines.findIndex((line) => line.amountSen <= 0);
}

export function senToDecimalStr(sen: number): string {
  if (!sen) return "";
  const whole = Math.floor(sen / 100);
  const cents = String(sen % 100).padStart(2, "0");
  return cents === "00" ? `${whole}` : `${whole}.${cents}`;
}

export function getCostLineKey(line: CostLineItem, fallbackIndex: number): string {
  if (line.clientId) return `cl-${line.clientId}`;
  if (line.id !== undefined) return `id-${line.id}`;
  if (line.ids && line.ids.length > 0) return `ids-${[...line.ids].sort((a, b) => a - b).join("-")}`;
  return `idx-${line.category}-${normalizeNote(line.note)}-${fallbackIndex}`;
}

function extractIds(line: CostLineItem): number[] {
  const result = [...(line.ids ?? [])];
  if (line.id !== undefined && !result.includes(line.id)) result.push(line.id);
  return result;
}

export function areIdsEqual(a?: number[], b?: number[]): boolean {
  const listA = [...(a ?? [])].sort((x, y) => x - y);
  const listB = [...(b ?? [])].sort((x, y) => x - y);
  return listA.length === listB.length && listA.every((v, i) => v === listB[i]);
}

/** Merge positive Cost Lines with identical (category, trimmed note); keep <= 0 drafts unmerged. */
export function consolidateCostLines(lines: CostLineItem[]): CostLineItem[] {
  const positive = lines.filter((l) => l.amountSen > 0);
  const grouped = groupCostLines(
    positive.map((l) => ({ amountSen: l.amountSen, category: l.category, note: normalizeCostLineNote(l.note) })),
  );

  // Build map from identity key -> merged item
  const mergedByKey = new Map<string, CostLineItem>();
  for (const g of grouped) {
    const key = `${g.category}\u0000${g.note ?? ""}`;
    const members = positive.filter(
      (l) => l.category === g.category && normalizeCostLineNote(l.note) === g.note,
    );
    const ids: number[] = [];
    for (const m of members) {
      for (const id of extractIds(m)) {
        if (!ids.includes(id)) ids.push(id);
      }
    }
    mergedByKey.set(key, {
      category: g.category,
      note: g.note,
      amountSen: g.amountSen,
      amountInput: members.length === 1 ? (members[0]!.amountInput ?? senToDecimalStr(g.amountSen)) : senToDecimalStr(g.amountSen),
      ids,
      clientId: members.find((m) => m.clientId)?.clientId,
    });
  }

  const emitted = new Set<string>();
  const out: CostLineItem[] = [];
  for (const line of lines) {
    if (line.amountSen <= 0) {
      out.push(line);
      continue;
    }
    const key = `${line.category}\u0000${normalizeCostLineNote(line.note) ?? ""}`;
    if (emitted.has(key)) continue;
    emitted.add(key);
    out.push(mergedByKey.get(key)!);
  }
  return out;
}

export function mergeCostLines(lines: CostLineItem[]): CostLineItem[] {
  return consolidateCostLines(
    lines.map((line) => ({
      category: line.category,
      note: normalizeCostLineNote(line.note),
      amountSen: line.amountSen,
      amountInput: line.amountInput ?? senToDecimalStr(line.amountSen),
      ids: extractIds(line),
      clientId: line.clientId,
    })),
  );
}

export function consolidateCostLinesForSave(lines: CostLineItem[]): {
  lines: CostLineItem[];
  amountErrorIndex: number | null;
} {
  try {
    const consolidated = consolidateCostLines(lines);
    const zeroIdx = findZeroCostLineIndex(consolidated);
    return { lines: consolidated, amountErrorIndex: zeroIdx === -1 ? null : zeroIdx };
  } catch {
    return { lines, amountErrorIndex: 0 };
  }
}

export function createNewCostLine(
  existing: CostLineItem[],
  category: CostCategory = "restock",
): { lines: CostLineItem[]; expandedIndex: number } {
  let consolidated = existing;
  try {
    consolidated = consolidateCostLines(existing);
  } catch {
    // Keep as-is on overflow.
  }
  const filledOnly = consolidated.filter((l) => l.amountSen > 0);
  const fresh: CostLineItem = {
    clientId: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    category,
    amountSen: 0,
    amountInput: "",
    note: "",
    ids: [],
  };
  return { lines: [...filledOnly, fresh], expandedIndex: filledOnly.length };
}

export type DraftField = "cash" | "tng" | "costLines";

export function rebaseCostLinesAfterSave(
  localLines: CostLineItem[],
  savedLines: CostLineItem[],
  touchedDuringSave: boolean,
): CostLineItem[] {
  if (!touchedDuringSave) return savedLines;
  const claimed = new Set<number>();
  return localLines.map((line) => {
    const matchIdx = savedLines.findIndex(
      (saved, i) =>
        !claimed.has(i) &&
        saved.category === line.category &&
        saved.amountSen === line.amountSen &&
        normalizeNote(saved.note) === normalizeNote(line.note),
    );
    if (matchIdx === -1) return line;
    claimed.add(matchIdx);
    return { ...line, id: savedLines[matchIdx]!.id, ids: savedLines[matchIdx]!.ids };
  });
}

export interface DraftFigures {
  cashInput: string;
  tngInput: string;
  costLines: CostLineItem[];
}

export interface DailySheetDraft extends DraftFigures {
  date: string;
  baseline: DraftFigures;
  touchedDuringSave: ReadonlySet<DraftField> | null;
  touched: boolean;
}

export type DraftEvent =
  | { type: "edited"; field: "cash" | "tng"; value: string }
  | { type: "edited"; field: "costLines"; lines: CostLineItem[] | ((lines: CostLineItem[]) => CostLineItem[]) }
  | { type: "tidied"; costLines: CostLineItem[] }
  | { type: "saveStarted" }
  | { type: "saveEnded" }
  | { type: "saved"; date: string; snapshot: DraftFigures }
  | { type: "deleted"; date: string }
  | { type: "loaded"; date: string; snapshot: DraftFigures }
  | { type: "reverted" };

export function newDraft(date: string, snapshot: DraftFigures): DailySheetDraft {
  return { date, ...snapshot, baseline: snapshot, touchedDuringSave: null, touched: false };
}

export function isDraftModified(draft: DraftFigures & { baseline: DraftFigures }): boolean {
  const { baseline } = draft;
  if (draft.cashInput.trim() !== baseline.cashInput.trim()) return true;
  if (draft.tngInput.trim() !== baseline.tngInput.trim()) return true;
  if (draft.costLines.length !== baseline.costLines.length) return true;
  return draft.costLines.some((curr, i) => {
    const base = baseline.costLines[i]!;
    return (
      curr.category !== base.category ||
      curr.amountSen !== base.amountSen ||
      normalizeNote(curr.note) !== normalizeNote(base.note) ||
      !areIdsEqual(curr.ids, base.ids)
    );
  });
}

export function loadKeepsDraft(draft: DailySheetDraft, date: string): boolean {
  return date === draft.date && (draft.touched || isDraftModified(draft));
}

export function draftReducer(draft: DailySheetDraft, event: DraftEvent): DailySheetDraft {
  switch (event.type) {
    case "edited": {
      const touchedDuringSave = draft.touchedDuringSave
        ? new Set(draft.touchedDuringSave).add(event.field)
        : null;
      const next = { ...draft, touched: true, touchedDuringSave };
      if (event.field !== "costLines") {
        return { ...next, [event.field === "cash" ? "cashInput" : "tngInput"]: event.value };
      }
      const lines = typeof event.lines === "function" ? event.lines(draft.costLines) : event.lines;
      return { ...next, costLines: lines };
    }
    case "tidied":
      return { ...draft, costLines: event.costLines };
    case "saveStarted":
      return { ...draft, touchedDuringSave: new Set() };
    case "saveEnded":
      return { ...draft, touchedDuringSave: null };
    case "saved": {
      if (event.date !== draft.date) return { ...draft, touchedDuringSave: null };
      const touched = draft.touchedDuringSave ?? new Set<DraftField>();
      const { snapshot } = event;
      return {
        ...draft,
        baseline: snapshot,
        cashInput: touched.has("cash") ? draft.cashInput : snapshot.cashInput,
        tngInput: touched.has("tng") ? draft.tngInput : snapshot.tngInput,
        costLines: rebaseCostLinesAfterSave(draft.costLines, snapshot.costLines, touched.has("costLines")),
        touchedDuringSave: null,
      };
    }
    case "deleted":
      return event.date === draft.date
        ? newDraft(draft.date, { cashInput: "", tngInput: "", costLines: [] })
        : draft;
    case "loaded":
      return loadKeepsDraft(draft, event.date)
        ? { ...draft, baseline: event.snapshot }
        : { ...newDraft(event.date, event.snapshot), touchedDuringSave: draft.touchedDuringSave };
    case "reverted":
      return { ...draft, ...draft.baseline, touched: false };
  }
}
