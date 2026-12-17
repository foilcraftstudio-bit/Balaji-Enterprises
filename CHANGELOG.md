# Changelog

All notable changes for **Murugan Enterprise CRM** are recorded here.

## [1.4.0] - 2026-12-16

### Frontend & Approved Backend Upgrade — Item 4: Job Detail Page, Printable Job Ticket & GST Invoice
- **Safe Pre-Item-4 Migration & Backup (`server/db.ts`, `server/backup.ts`)**:
  - Created manual pre-Item-4 backup `backups/crm-pre-item4-2026-12-16.db` and added idempotent schema migration that auto-creates a `crm-pre-item4-*.db` safety copy before altering pre-existing non-empty databases (`pruneOldBackups` preserves `crm-pre-*` backups).
  - Added `settings` table (`id = 1`, defaults: `business_name = 'Balaji Enterprises'`, `state_code = '27'`, empty `default_hsn_sac` and placeholders for GSTIN/address/bank/terms) with automatic audit triggers (`hasSoftDelete: false`).
  - Added `invoice_no`, `hsn_sac`, and `place_of_supply` columns to `job_orders` (plus unique partial index `idx_jobs_invoice_no` without backfilling existing jobs).
- **Settings & Invoice Endpoints (`server/routes/core.ts`)**:
  - Added `GET /api/settings` and Admin-only `PUT /api/settings` (automatically audit-logged).
  - Added `POST /api/jobs/:id/assign-invoice` generating strictly sequential Indian financial-year invoice numbers (`INV/YY-YY/0001`, <= 16 chars) on first Print Invoice click; locked `invoice_no` edits to Admin only (`PUT /api/jobs/:id`).
  - Supported `hsn_sac` and `place_of_supply` (2-digit Indian GST state code) with automatic audit logging.
- **Job Detail, Print Layouts & Admin Settings (`src/pages/JobDetailPage.tsx`, `src/pages/AdminSettingsPage.tsx`, `src/components/JobFormModal.tsx`, `src/utils/format.ts`, `src/index.css`, `src/App.tsx`, `src/pages/JobsPage.tsx`, `src/pages/Customer360Page.tsx`)**:
  - Clicking any job from the Kanban board, Jobs table, Customer 360, or Global Search opens `#jobs/<id>` (`JobDetailPage.tsx`), persisting across `F5` refresh and excluding soft-deleted jobs.
  - Shows full job specs, clickable customer link to Customer 360, Money summary & receipts list, status selector, Edit Job, Admin-only Delete, Change History timeline, **Place of supply (state)** dropdown (defaults from customer GSTIN or `27`), and `"Confirm HSN/SAC code and GST rate with your CA."` note.
  - Added A4 `@media print` stylesheet (`.no-print` / `.print-only-container`) printing only the **Job Ticket (no prices)** or **GST Tax Invoice** (legal name `Balaji Enterprises`, optional smaller trade name, CGST+SGST for intra-state vs IGST for inter-state, total in figures and Indian words, unregistered customer handling, bank details, terms, and `"For Balaji Enterprises"` signatory line).
  - Added Business & GST Invoice Settings form in `AdminSettingsPage.tsx` and HSN/SAC + locked Invoice No fields in `JobFormModal.tsx`.
  - Added Item 4 verification tests in `tests/crm.test.ts` covering settings permissions/audit, FY invoice numbering/lock, place of supply, and idempotent `pre-item4` migration.

## [1.3.0] - 2026-12-12

### Frontend Upgrade — Item 3: Customer 360 Page
- Added `src/pages/Customer360Page.tsx` and `src/components/CustomerFormModal.tsx`:
  - Clicking any customer from the Customers list or Global Search navigates to `#customers/<id>` and opens their dedicated Customer 360 view (persists on `F5` refresh).
  - Top profile header with name, contact person, phone, email, address, GSTIN, credit terms, status, and notes.
  - Summary cards for **Total Billed**, **Total Received**, and **Balance Due**.
  - Sections for **Job Orders** (with empty state when none), **Receipts**, **Follow-ups** (with one-click Done/Pending toggle), and **Change History Timeline** (with before/after `Old Value` -> `New Value` diffs).
  - Action buttons for **Edit Customer**, **`+ New Job`** (customer pre-selected via `JobFormModal`), and **`+ Follow-up`** (customer pre-selected).
  - Uses existing endpoints only (`GET /api/customers`, `GET /api/jobs`, `GET /api/receipts`, `GET /api/follow-ups`, `GET /api/history/customers/:id`); soft-deleted customers are excluded and Staff cannot delete.

## [1.2.0] - 2026-12-10

### Frontend Upgrade — Item 2: Top-Bar Global Search & `+ New Job` Quick Button
- Added `src/components/GlobalSearch.tsx` and integrated it into the sticky top bar in `src/App.tsx`:
  - Read-only live search as you type (180ms debounce) across active Customers (`name`, `phone`) and Jobs (`job_no`, `customer_name`, `customer_phone`).
  - Results are grouped into **Customers** and **Jobs**; shows `"No results found"` when nothing matches; soft-deleted records are excluded.
  - Clicking a result opens that customer or job record directly (`src/pages/CustomersPage.tsx`, `src/pages/JobsPage.tsx`).
  - Responsive layout stacks cleanly on narrow mobile phone screens.
- Extracted `src/components/JobFormModal.tsx` from `JobsPage.tsx` and wired the top-bar **`+ New Job`** button so both Admin and Staff can create a job from any page without duplicating form logic.

## [1.1.0] - 2026-12-10

### Frontend Upgrade — Item 1: Kanban Job Board & Table Toggle
- Updated `src/pages/JobsPage.tsx` and `src/App.tsx`:
  - Synced active page with `window.location.hash` (`#jobs`, `#customers`, etc.) so refreshing the browser (`F5`) keeps you on the Jobs page and restores the logged-in user's saved **Board | Table** choice from `localStorage`.
  - Added a 5-column Kanban board (`Quote`, `In Production`, `Ready`, `Delivered`, `Paid`) alongside a **Board | Table** view toggle remembered per logged-in user in `localStorage`.
  - Desktop drag-and-drop calls existing `PUT /api/jobs/:id` so SQLite audit triggers record every status change with the active user; failed saves revert the card to its original column and show an error toast.
  - Mobile screens (`< 768px`) display a status dropdown directly on each card instead of drag-and-drop.
  - `Delivered` and `Paid` columns filter to the last 60 days by default with a **Show all** toggle.
  - Staff can move cards between columns; soft delete and restore remain Admin-only.

## [1.0.0] - 2026-12-10

### Phase 1 — Database & Authentication
- Created project configuration (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/index.css`).
- Built local SQLite schema (`./data/crm.db`) in `server/db.ts` with `WAL` mode and `foreign_keys = ON`.
- Implemented bcrypt password hashing (`bcryptjs`) and HTTP-only session cookies with `Admin` and `Staff` roles in `server/auth.ts` and `server/routes/auth.ts`.
- Added Indian formatters and 15-character GSTIN + `DD-MM-YYYY` validation in `server/utils/format.ts` and `src/utils/format.ts`.
- Built login page (`src/pages/LoginPage.tsx`) and responsive mobile/desktop sidebar shell (`src/App.tsx`).

### Phase 2 — Core Modules & Sample Seeder
- Implemented CRUD APIs and UI pages for:
  - Customers (`src/pages/CustomersPage.tsx`)
  - Job Orders (`src/pages/JobsPage.tsx`) with auto job numbers (`JOB-YYYY-XXXX`), GST math, and balance due
  - Customer Receipts (`src/pages/ReceiptsPage.tsx`) with auto balance due
  - Vendors (`src/pages/VendorsPage.tsx`) with outstanding payable calculation
  - Purchases (`src/pages/PurchasesPage.tsx`)
  - Vendor Payments (`src/pages/VendorPaymentsPage.tsx`)
  - Follow-ups / Tasks (`src/pages/FollowUpsPage.tsx`)
- Added `server/seed.ts` (`npm run seed`) with 10 Mumbai customers, 15 job orders, 8 vendors, receipts, purchases, vendor payments, and follow-ups.

### Phase 3 — Automatic Change Monitoring, SSE Live Feed, Record History & Restore
- Added automatic SQLite `AFTER INSERT`, `AFTER UPDATE`, and `AFTER DELETE` triggers in `server/db.ts` backed by `_audit_context` and `withAuditActor` in `server/audit.ts`.
- Added Server-Sent Events endpoint (`GET /api/activity/stream`) and live `ActivityPage` (`src/pages/ActivityPage.tsx`) with date range, user, module, action, and text search filters.
- Added `HistoryModal` (`src/components/HistoryModal.tsx`) showing before/after diffs on every record.
- Implemented soft deletes across all 7 modules and Admin Trash & Restore (`src/pages/TrashPage.tsx`).

### Phase 4 — Dashboard, Excel Import/Export & Automatic Daily Backups
- Built Dashboard (`src/pages/DashboardPage.tsx` + `GET /api/dashboard`) with Month/Year/Customer/Vendor filters, Today's follow-ups, Jobs by Status, Pending Receivables/Payables, Monthly Sales vs Purchases, GST Collected vs Paid, and Profit & Loss.
- Built 2-step Excel Import wizard (`src/pages/ImportPage.tsx`) scanning `./import/` with column-mapping approval, row preview, duplicate detection, and single audit entry logging.
- Added Admin CSV & Excel exports (`GET /api/export/:module`) for `audit_log` and every module.
- Added daily automatic SQLite backups (`server/backup.ts`) to `./backups/` retaining the latest 30 files, plus manual backup & user management in `src/pages/AdminSettingsPage.tsx`.
- Added automated integration test suite in `tests/crm.test.ts`.
