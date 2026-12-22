export type UserRole = 'Admin' | 'Staff';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  trade_name: string;
  gstin: string;
  state_code: string;
  address: string;
  phone: string;
  email: string;
  default_hsn_sac: string;
  bank_details: string;
  invoice_terms: string;
  logo_data_url?: string;
  gst_bill_due_soon_days?: number;
  gst_bill_overdue_days?: number;
  non_gst_bill_due_soon_days?: number;
  non_gst_bill_overdue_days?: number;
  gst_credit_risk_days?: number;
  updated_at: string;
}

export interface Customer {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  credit_terms_days: number;
  status: 'Lead' | 'Active' | 'Inactive';
  notes: string;
  total_jobs?: number;
  total_billed?: number;
  total_received?: number;
  balance_due?: number;
  created_at: string;
  updated_at: string;
}

export interface JobOrder {
  id: number;
  job_no: string;
  invoice_no?: string | null;
  hsn_sac?: string;
  place_of_supply?: string;
  job_date: string;
  customer_id: number;
  customer_name?: string;
  customer_phone?: string;
  customer_gstin?: string;
  description: string;
  product_type: 'Visiting Card' | 'Box' | 'Label' | 'Foil Stamping' | 'Other';
  size: string;
  material: string;
  quantity: number;
  rate: number;
  amount: number;
  gst_percent: number;
  gst_amount: number;
  total: number;
  delivery_date: string;
  status: 'Quote' | 'In Production' | 'Ready' | 'Delivered' | 'Paid';
  notes: string;
  amount_paid?: number;
  balance_due?: number;
  updated_at?: string;
}

export interface CustomerReceipt {
  id: number;
  receipt_no: string;
  job_id: number;
  job_no?: string;
  job_description?: string;
  job_total?: number;
  customer_id: number;
  customer_name?: string;
  amount: number;
  receipt_date: string;
  mode: 'Cash' | 'UPI' | 'Bank' | 'Cheque';
  reference_no: string;
  notes: string;
  balance_due?: number;
}

export interface Vendor {
  id: number;
  name: string;
  contact: string;
  phone: string;
  gstin: string;
  category: string;
  opening_payable: number;
  notes: string;
  total_purchases?: number;
  total_paid?: number;
  outstanding_payable?: number;
}

export interface Purchase {
  id: number;
  purchase_date: string;
  vendor_id: number;
  vendor_name?: string;
  item: string;
  category: string;
  quantity: number;
  rate: number;
  amount: number;
  gst_percent: number;
  gst_amount: number;
  total: number;
  bill_no: string;
  payment_status: 'Paid' | 'Unpaid';
  paid_against_bill?: number;
  notes: string;
}

export interface VendorPayment {
  id: number;
  vendor_id: number;
  vendor_name?: string;
  purchase_id: number | null;
  purchase_bill_no?: string | null;
  purchase_item?: string | null;
  amount: number;
  payment_date: string;
  mode: 'Cash' | 'UPI' | 'Bank' | 'Cheque';
  reference_no: string;
  notes: string;
}

export interface FollowUp {
  id: number;
  customer_id: number | null;
  customer_name?: string | null;
  job_id: number | null;
  job_no?: string | null;
  title: string;
  due_date: string;
  status: 'Pending' | 'Done';
  notes: string;
}

export interface AuditLogEntry {
  id: number;
  timestamp: string;
  user_id: number | null;
  username: string;
  table_name: string;
  record_id: string;
  action: 'create' | 'update' | 'delete' | 'restore' | 'import';
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  summary: string;
}

export interface TrashItem {
  table_name: string;
  id: number;
  label: string;
  deleted_at: string;
  deleted_by: string | null;
}

export interface ExpenseCategory {
  id: number;
  name: string;
  include_in_pnl: number;
  is_hidden: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ExpenseTemplate {
  id: number;
  name: string;
  category_id: number;
  category_name?: string;
  category_is_hidden?: number;
  default_amount: number;
  due_day: number;
  payment_mode: 'Cash' | 'UPI' | 'Bank' | 'Cheque';
  paid_to: string;
  notes: string;
  is_paused: number;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: number;
  expense_date: string;
  category_id: number;
  category_name?: string;
  category_include_in_pnl?: number;
  category_is_hidden?: number;
  template_id: number | null;
  template_name?: string | null;
  amount: number;
  gst_amount: number;
  total: number;
  payment_mode: 'Cash' | 'UPI' | 'Bank' | 'Cheque';
  paid_to: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface StockType {
  id: number;
  name: string;
  is_hidden: number;
  is_foil: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StockUnit {
  id: number;
  name: string;
  is_hidden: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StockItem {
  id: number;
  name: string;
  type_id: number;
  type_name?: string;
  type_is_hidden?: number;
  type_is_foil?: number;
  unit_id: number;
  unit_name?: string;
  unit_is_hidden?: number;
  reorder_level: number;
  foil_colour: string;
  foil_width_mm: number | null;
  foil_roll_length_m: number | null;
  location: string;
  notes: string;
  current_stock: number;
  created_at: string;
  updated_at: string;
}

export interface StockMovement {
  id: number;
  item_id: number;
  item_name?: string;
  item_type_id?: number;
  type_name?: string;
  type_is_hidden?: number;
  unit_name?: string;
  unit_is_hidden?: number;
  movement_date: string;
  movement_type: 'in' | 'out' | 'adjustment';
  quantity: number;
  quantity_delta: number;
  counted_quantity: number | null;
  source: string;
  purchase_id: number | null;
  purchase_bill_no?: string | null;
  purchase_date?: string | null;
  purchase_deleted_at?: string | null;
  expense_id: number | null;
  expense_paid_to?: string | null;
  expense_date?: string | null;
  expense_deleted_at?: string | null;
  reason: string;
  job_id: number | null;
  job_no?: string | null;
  job_deleted_at?: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export type PageKey =
  | 'dashboard'
  | 'customers'
  | 'jobs'
  | 'receipts'
  | 'vendors'
  | 'purchases'
  | 'vendor-payments'
  | 'expenses'
  | 'stock'
  | 'follow-ups'
  | 'reports'
  | 'activity'
  | 'trash'
  | 'import'
  | 'admin';
