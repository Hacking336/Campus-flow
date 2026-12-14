export type Role = "student" | "registrar" | "custodian" | "admin";
export type DocStatus = "requested" | "processing" | "ready" | "claimed" | "cancelled";
export type UniformStatus = "ordered" | "ready" | "claimed" | "cancelled";
export type TailoringStatus = "queued" | "sewing" | "finished";
export type Category = "PE" | "General" | "Nursing";

export interface User {
  id: number;
  username: string;
  role: Role;
  full_name: string;
  email: string | null;
  avatar: string | null;
  student_no: string | null;
}

export interface Student {
  student_no: string;
  full_name: string;
  program: string | null;
  year_level: string | null;
  section: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentWithCounts extends Student {
  ready_documents: number;
  ready_uniforms: number;
  pending_documents: number;
  pending_uniforms: number;
  has_account: number;
  avatar: string | null;
}

export interface DocumentRecord {
  id: number;
  student_no: string;
  doc_type: string;
  status: DocStatus;
  date_requested: string | null;
  date_ready: string | null;
  estimated_completion_date: string | null;
  estimated_completion_note: string | null;
  remarks: string | null;
  encoded_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  full_name?: string;
  program?: string | null;
}

export interface UniformOrder {
  id: number;
  student_no: string;
  category: Category;
  item: PeItem | null;
  size: string | null;
  quantity: number;
  status: UniformStatus;
  tailoring_status: TailoringStatus | null;
  date_ordered: string;
  time_ordered: string | null;
  remarks: string | null;
  inventory_deducted: number;
  encoded_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  full_name?: string;
  program?: string | null;
}

export type PeItem = "Pants" | "Shirt";

export interface InventoryItem {
  item: PeItem;
  size: string;
  quantity: number;
  /** Pieces claimed in the last 30 days and the cover that gives. */
  claimed_30d?: number;
  days_left?: number | null;
  reorder?: boolean;
}

export interface InventoryGroup {
  item: PeItem;
  size_range: string;
  sizes: InventoryItem[];
  total: number;
}

export interface SettingsMap {
  [key: string]: string | undefined;
}

export interface ActivityEntry {
  id: number;
  actor: string;
  action: string;
  entity: string;
  entity_id: string | null;
  detail: string | null;
  created_at: string;
  /** Set when this row is a status change that can be undone. */
  undo_id?: number | null;
  undo_undone_at?: string | null;
}

export interface Representative {
  id: number;
  student_no: string;
  representative_name: string;
  representative_id_number: string | null;
  notes: string | null;
  status: string;
  created_at: string;
}

export interface QueueReportRow {
  key: string;
  total: number;
  ready: number;
  claimed: number;
  pending: number;
  avg_days_to_ready: number | null;
  avg_days_to_claim: number | null;
}

export interface QueueReport {
  scope: string;
  window_days: number;
  documents: { rows: QueueReportRow[]; totals: { total: number; ready: number; claimed: number; pending: number } };
  uniforms: { rows: QueueReportRow[]; totals: { total: number; ready: number; claimed: number; pending: number } };
  oldest: {
    kind: "document" | "uniform";
    id: number;
    student_no: string;
    full_name: string;
    item: string;
    office: string;
    ready_since: string;
    days_waiting: number;
    pickup_until: string | null;
    overdue: boolean;
  }[];
  overdue: number;
  generated_at: string;
}

export interface ReleaseSheetRow {
  kind: "document" | "uniform";
  student_no: string;
  full_name: string;
  item: string;
  office: string;
  reference: string | null;
  released_by: string | null;
  at: string;
  pickup_until?: string | null;
}

export interface TimelineEvent {
  id: number;
  entity: string;
  entity_id: string;
  student_no: string;
  event_type: string;
  title: string;
  description: string | null;
  actor: string | null;
  created_at: string;
}

export interface Notification {
  id: number;
  user_id: number;
  title: string;
  message: string;
  type: "info" | "success" | "warning" | "error";
  entity: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface DocumentRequirement {
  id: number;
  doc_type: string;
  requirement: string;
  required: number;
  sort_order: number;
  created_at: string;
}

export interface FileUpload {
  id: number;
  student_no: string;
  document_id: number | null;
  requirement_id: number | null;
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by: string;
  created_at: string;
}

export interface PeStockSize {
  item: PeItem;
  size: string;
  quantity: number;
  available: boolean;
  low: boolean;
}

export interface PeStockGroup {
  item: PeItem;
  size_range: string;
  total_quantity: number;
  available_count: number;
  sizes: PeStockSize[];
}

export interface OverviewResponse {
  student: Student;
  documents: DocumentRecord[];
  uniforms: UniformOrder[];
  account: { has_account: number; username?: string; avatar?: string | null; created_at?: string };
  summary: {
    ready_documents: number;
    ready_uniforms: number;
    ready_total: number;
    pending_documents: number;
    pending_uniforms: number;
    tailoring: { id: number; category: Category; tailoring_status: TailoringStatus | null }[];
  };
  pe_stock: PeStockGroup[];
  representatives: Representative[];
  pickup_window_days: number;
  settings: SettingsMap;
}

export interface DashboardResponse {
  totals: {
    documents_ready: number;
    uniforms_ready: number;
    documents_pending: number;
    uniforms_pending: number;
    tailoring_active: number;
    claimed_today: number;
    students: number;
    accounts: number;
  };
  documents: Record<string, number>;
  uniforms: Record<string, number>;
  tailoring: Record<string, number>;
  inventory: InventoryGroup[];
  low_stock: InventoryItem[];
  readyDocuments: DocumentRecord[];
  readyUniforms: UniformOrder[];
  recentActivity: ActivityEntry[];
  settings: SettingsMap;
}
