import { api } from "./api";
import { uniformLabel } from "./format";
import type {
  DocumentRecord,
  QueueReport,
  QueueReportRow,
  ReleaseSheetRow,
  UniformOrder,
} from "./types";

/**
 * Older API builds do not have the report routes yet and answer "API route not
 * found". The Reports page then builds the same numbers from the record lists
 * that every build has, so the page still works until the server is updated.
 */

const DAY = 86_400_000;

export function isMissingRouteError(error: unknown) {
  return /route not found/i.test(String((error as Error)?.message ?? ""));
}

function dayNumber(value?: string | null) {
  if (!value) return null;
  const text = value.length === 10 ? `${value}T00:00:00Z` : value;
  const time = Date.parse(text);
  return Number.isFinite(time) ? Math.floor(time / DAY) : null;
}

function localDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysBetween(from?: string | null, to?: string | null) {
  const a = dayNumber(from);
  const b = dayNumber(to);
  return a === null || b === null ? null : b - a;
}

function addDays(value: string, days: number) {
  const start = dayNumber(value);
  return start === null ? null : new Date((start + days) * DAY).toISOString().slice(0, 10);
}

function average(values: (number | null)[]) {
  const numbers = values.filter((value): value is number => value !== null);
  if (numbers.length === 0) return null;
  return Math.round((numbers.reduce((sum, value) => sum + value, 0) / numbers.length) * 10) / 10;
}

function scopeFor(role: string) {
  if (role === "registrar") return "documents";
  if (role === "custodian") return "uniforms";
  return "all";
}

async function loadRecords(scope: string) {
  const [documents, uniforms, settings] = await Promise.all([
    scope === "uniforms"
      ? Promise.resolve({ documents: [] as DocumentRecord[] })
      : api<{ documents: DocumentRecord[] }>("/documents?limit=1000"),
    scope === "documents"
      ? Promise.resolve({ uniforms: [] as UniformOrder[] })
      : api<{ uniforms: UniformOrder[] }>("/uniforms?limit=1000"),
    api<{ settings: Record<string, string> }>("/settings").catch(() => ({
      settings: {} as Record<string, string>,
    })),
  ]);
  const windowDays = Math.max(1, Number(settings.settings.pickup_window_days) || 30);
  return { documents: documents.documents ?? [], uniforms: uniforms.uniforms ?? [], windowDays };
}

function emptyTotals() {
  return { total: 0, ready: 0, claimed: 0, pending: 0 };
}

function totalsFor(rows: QueueReportRow[]) {
  return rows.reduce(
    (sum, row) => ({
      total: sum.total + row.total,
      ready: sum.ready + row.ready,
      claimed: sum.claimed + row.claimed,
      pending: sum.pending + row.pending,
    }),
    emptyTotals()
  );
}

export async function loadFallbackReport(role: string): Promise<QueueReport> {
  const scope = scopeFor(role);
  const { documents, uniforms, windowDays } = await loadRecords(scope);

  const docGroups = new Map<string, DocumentRecord[]>();
  for (const doc of documents) {
    const key = doc.doc_type;
    docGroups.set(key, [...(docGroups.get(key) ?? []), doc]);
  }
  const documentRows: QueueReportRow[] = [...docGroups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rows]) => ({
      key,
      total: rows.length,
      ready: rows.filter((row) => row.status === "ready").length,
      claimed: rows.filter((row) => row.status === "claimed").length,
      pending: rows.filter((row) => ["requested", "processing"].includes(row.status)).length,
      avg_days_to_ready: average(
        rows
          .filter((row) => ["ready", "claimed"].includes(row.status))
          .map((row) => daysBetween(row.date_requested, row.date_ready ?? row.updated_at))
      ),
      avg_days_to_claim: average(
        rows
          .filter((row) => row.status === "claimed")
          .map((row) => daysBetween(row.date_ready, row.updated_at))
      ),
    }));

  const uniformGroups = new Map<string, UniformOrder[]>();
  for (const uniform of uniforms) {
    uniformGroups.set(uniform.category, [...(uniformGroups.get(uniform.category) ?? []), uniform]);
  }
  const uniformRows: QueueReportRow[] = [...uniformGroups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rows]) => ({
      key,
      total: rows.length,
      ready: rows.filter((row) => row.status === "ready").length,
      claimed: rows.filter((row) => row.status === "claimed").length,
      pending: rows.filter((row) => row.status === "ordered").length,
      avg_days_to_ready: average(
        rows
          .filter((row) => ["ready", "claimed"].includes(row.status))
          .map((row) => daysBetween(row.date_ordered, row.updated_at))
      ),
      avg_days_to_claim: average(
        rows
          .filter((row) => row.status === "claimed")
          .map((row) => daysBetween(row.date_ordered, row.updated_at))
      ),
    }));

  const today = Date.now();
  const oldest = [
    ...documents
      .filter((doc) => doc.status === "ready")
      .map((doc) => ({
        kind: "document" as const,
        id: doc.id,
        student_no: doc.student_no,
        full_name: doc.full_name ?? "",
        item: doc.doc_type,
        office: "Registrar's Office",
        ready_since: doc.date_ready ?? doc.updated_at,
      })),
    ...uniforms
      .filter((uniform) => uniform.status === "ready")
      .map((uniform) => ({
        kind: "uniform" as const,
        id: uniform.id,
        student_no: uniform.student_no,
        full_name: uniform.full_name ?? "",
        item: uniformLabel(uniform.category, uniform.item),
        office: "Property Office",
        ready_since: uniform.updated_at,
      })),
  ]
    .map((row) => {
      const start = dayNumber(row.ready_since);
      const days = start === null ? 0 : Math.max(0, Math.floor((today - start * DAY) / DAY));
      return {
        ...row,
        days_waiting: days,
        pickup_until: addDays(row.ready_since, windowDays),
        overdue: days > windowDays,
      };
    })
    .sort((a, b) => b.days_waiting - a.days_waiting)
    .slice(0, 10);

  return {
    scope,
    window_days: windowDays,
    documents: { rows: documentRows, totals: totalsFor(documentRows) },
    uniforms: { rows: uniformRows, totals: totalsFor(uniformRows) },
    oldest,
    overdue: oldest.filter((row) => row.overdue).length,
    generated_at: new Date().toISOString(),
  };
}

export async function loadFallbackSheet(
  role: string,
  mode: "claimed" | "ready",
  date: string
): Promise<ReleaseSheetRow[]> {
  const scope = scopeFor(role);
  const { documents, uniforms, windowDays } = await loadRecords(scope);
  const rows: ReleaseSheetRow[] = [];

  if (mode === "ready") {
    for (const doc of documents) {
      if (doc.status !== "ready") continue;
      const at = doc.date_ready ?? doc.updated_at;
      if ((doc.date_ready ?? localDay(doc.updated_at)).slice(0, 10) !== date) continue;
      rows.push({
        kind: "document",
        student_no: doc.student_no,
        full_name: doc.full_name ?? "",
        item: doc.doc_type,
        office: "Registrar's Office",
        reference: null,
        released_by: null,
        at,
        pickup_until: addDays(at, windowDays),
      });
    }
    for (const uniform of uniforms) {
      if (uniform.status !== "ready" || localDay(uniform.updated_at) !== date) continue;
      rows.push({
        kind: "uniform",
        student_no: uniform.student_no,
        full_name: uniform.full_name ?? "",
        item: uniformLabel(uniform.category, uniform.item),
        office: "Property Office",
        reference: null,
        released_by: null,
        at: uniform.updated_at,
        pickup_until: addDays(uniform.updated_at, windowDays),
      });
    }
    return rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
  }

  const claimed: { kind: "document" | "uniform"; id: number; at: string; row: ReleaseSheetRow }[] = [];
  for (const doc of documents) {
    if (doc.status !== "claimed" || localDay(doc.updated_at) !== date) continue;
    claimed.push({
      kind: "document",
      id: doc.id,
      at: doc.updated_at,
      row: {
        kind: "document",
        student_no: doc.student_no,
        full_name: doc.full_name ?? "",
        item: doc.doc_type,
        office: "Registrar's Office",
        reference: null,
        released_by: doc.updated_by,
        at: doc.updated_at,
      },
    });
  }
  for (const uniform of uniforms) {
    if (uniform.status !== "claimed" || localDay(uniform.updated_at) !== date) continue;
    claimed.push({
      kind: "uniform",
      id: uniform.id,
      at: uniform.updated_at,
      row: {
        kind: "uniform",
        student_no: uniform.student_no,
        full_name: uniform.full_name ?? "",
        item: uniformLabel(uniform.category, uniform.item),
        office: "Property Office",
        reference: null,
        released_by: uniform.updated_by,
        at: uniform.updated_at,
      },
    });
  }

  // The receipt holds the receipt number, the person who released the item and
  // the exact release time. Take it when the old server has it.
  await Promise.all(
    claimed.map(async (entry) => {
      try {
        const payload = await api<{
          receipt: { receipt_number: string; released_by: string; released_at: string };
        }>(`/receipts/${entry.kind}/${entry.id}`);
        entry.row.reference = payload.receipt.receipt_number;
        entry.row.released_by = payload.receipt.released_by;
        entry.row.at = payload.receipt.released_at;
      } catch {
        // No receipt: the record's own fields still make a usable row.
      }
    })
  );

  rows.push(...claimed.map((entry) => entry.row));
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}
