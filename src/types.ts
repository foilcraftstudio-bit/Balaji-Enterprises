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

export type PageKey =
  | 'dashboard'
  | 'customers'
  | 'jobs'
  | 'receipts'
  | 'vendors'
  | 'purchases'
  | 'vendor-payments'
  | 'follow-ups'
  | 'reports'
  | 'activity'
  | 'trash'
  | 'import'
  | 'admin';
