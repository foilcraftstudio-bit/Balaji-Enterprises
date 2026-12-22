# Changelog

All notable changes for **Murugan Enterprise CRM** are recorded here.

## [1.9.0] - 2026-12-22

### Added
- **Item 9 — Inventory (Stock) Tracking**:
  - Added 4 new tables (`stock_types`, `stock_units`, `stock_items`, `stock_movements`) with full audit triggers in `server/db.ts`, seeded 7 starter types (including `Foil` with colour/width/length fields) and 10 starter units (`Piece` and `Item` available for all types), and added an idempotent `pre-item9` migration creating `crm-pre-item9-YYYY-MM-DD.db` before adding tables on existing databases.
  - Added 14 new endpoints in `server/routes/core.ts` (`/api/stock-types`, `/api/stock-units`, `/api/stock-items`, `/api/stock-movements`) computing `current_stock` strictly from active movement history (no stored stock column), restricting `reorder_level` creation/edits and type/unit management and delete/restore to Admin, enforcing trimmed case-insensitive active item name uniqueness, blocking stock outs/edits/deletes that would make stock negative, rejecting no-change adjustments, and never hard-deleting types, units, or items.
  - Built **Stock** page (`src/pages/StockPage.tsx`, added to left sidebar in `src/App.tsx`, logic in `src/utils/stock.ts`) with Stock In (Purchase / Expense / Opening stock, quantity-only), Stock Out (reason + optional Job link), Physical Count Adjustment, item movement history ledger with running balance, `"Linked bill deleted"` badge when a linked Purchase or Expense was soft-deleted, grey `"Set reorder level"` badge on items with `reorder_level = 0`, type/status/search filters, Admin **Types & Units** manager, and Admin CSV/Excel exports (`src/utils/listExport.ts`).
  - Added **Low stock items** & **Items without a reorder level** clickable card on `src/pages/DashboardPage.tsx` and the **Stock Summary Report** (Opening, In, Out, Adjustments, Closing per date range) with Admin Excel export in `src/pages/ReportsPage.tsx` and `src/utils/reportExport.ts`.
  - Added Item 9 automated tests in `tests/crm.test.ts` verifying stock in/out/adjustment, negative stock blocking, no-change adjustment rejection, deleted linked bill preservation, `reorder_level = 0` alert handling, hidden types & renamed items, exports, settings isolation, and idempotent `pre-item9` migration.

## [1.8.0] - 2026-12-22

### Added
- **Item 8 — Daily Expense Tracking & Recurring Expenses**:
  - Added 3 new tables (`expense_categories`, `expense_templates`, `expenses`) with full `INSERT`/`UPDATE`/`DELETE`/`RESTORE` triggers in `server/db.ts`, seeded 14 starter categories (all `include_in_pnl = 1` by default), and added an idempotent `pre-item8` migration creating `crm-pre-item8-YYYY-MM-DD.db` before adding tables on existing databases.
  - Added 11 new endpoints in `server/routes/core.ts` (`/api/expense-categories`, `/api/expense-templates`, `/api/expenses`) enforcing Staff vs Admin permissions, pre-GST `Amount` (`total = amount + gst_amount`), `amount > 0`, `gst_amount >= 0`, `payment_mode` validation, soft delete + Admin Trash restore, and no hard deletion on categories.
  - Built **Expenses** page (`src/pages/ExpensesPage.tsx`, added to left sidebar in `src/App.tsx`) with fast entry form, optional `"GST amount (only if you hold a valid GST bill)"`, category-specific guidance notes (Foil Rolls, Salary and Wages, General), **"Due this month"** recurring box with **"Record now"** pre-fill (clamping due day `29/30/31` to the last day of shorter months and marking done on either template save or manual entry in the same category/month), filters (`Today`, `This month`, `Last month`, `This financial year`, `All time`, Category, Payment Mode), Totals bar with per-category subtotals, Admin-only filtered CSV/Excel exports (`src/utils/listExport.ts`), and Admin tabs for **Recurring Templates** and **Categories** (including `"Include in P&L"` explanation).
  - Updated **Reports** (`src/utils/reports.ts`, `src/pages/ReportsPage.tsx`, `src/utils/reportExport.ts`): added **Monthly Expenses by Category** report with `.xlsx` export, added **Operating Expenses** and **Net Profit = Gross Profit − Operating Expenses** to **Monthly P&L** and its `.xlsx` export (excluding categories with `include_in_pnl = 0` and soft-deleted expenses), and added `"GST recorded on Expenses is not included in this summary."` note to **GST Summary**.
  - Updated **Dashboard** (`src/pages/DashboardPage.tsx`, `src/utils/expenses.ts`) with **This month's expenses** and **Recurring due this month** cards alongside the Item 8b vendor alert cards in a responsive 4-card grid.
  - Added automated Item 8 tests in `tests/crm.test.ts` verifying all validations, shorter-month `29/30/31` due days, hidden/renamed categories, P&L-excluded categories, soft-delete exclusion, settings isolation, and idempotent `pre-item8` migration.

## [1.8.0-b] - 2026-12-22

### Added
- **Item 8b — Vendor Payment Alerts**:
  - Added 5 integer alert threshold columns to `settings` in `server/db.ts` (`gst_bill_due_soon_days` default `20`, `gst_bill_overdue_days` default `30`, `non_gst_bill_due_soon_days` default `150`, `non_gst_bill_overdue_days` default `180`, `gst_credit_risk_days` default `150`), added them to `settings.trackedColumns` in `TRACKED_TABLES` for per-field `trg_settings_au` audit logging, and added an idempotent `pre-item8b` migration (`crm-pre-item8b-YYYY-MM-DD.db` backup preserved across pruning).
  - Updated Admin-only `PUT /api/settings` in `server/routes/core.ts` to validate whole numbers `>= 1`, enforce `due_soon < overdue` for both GST and non-GST bills and `gst_credit_risk_days <= 179`, and preserve omitted groups so saving business details, logo, or alert days never resets the others.
  - Added shared read-only helper `src/utils/vendorAlerts.ts` (`evaluatePurchaseAlert`, `summarizeVendorAlerts`, `resolveVendorAlertSettings`) treating `gst_amount > 0` as GST bills, `gst_amount === 0` as non-GST bills, using remaining balance (`total - paid_against_bill`) for part-paid bills, and never alerting on fully paid or soft-deleted bills.
  - Added **Vendor Payment Alert Rules** editor in `src/pages/AdminSettingsPage.tsx` with plain-language rules beside every threshold and inline/toast validation errors.
  - Added bill-age days, amber **Due soon** / red **Overdue** badges, red **GST credit at risk (180-day rule)** badge, part-paid balance indicator, and **Due soon / Overdue / All** filter in `src/pages/PurchasesPage.tsx` and `src/utils/listFilters.ts`.
  - Added clickable **Vendor bills due soon** and **Vendor bills overdue** cards (count + remaining balance) on `src/pages/DashboardPage.tsx` routing to pre-filtered `PurchasesPage` via `src/App.tsx`.
  - Added **Overdue Bills** column (per vendor + total row) to Vendor Payables Ageing in `src/utils/reports.ts`, `src/pages/ReportsPage.tsx`, and the Excel workbook in `src/utils/reportExport.ts`.
  - Added Item 8b automated test suite in `tests/crm.test.ts` verifying the 19/21/31/149/151/181/paid/soft-deleted dataset, independent saving & validation of all 3 settings groups, `audit_log` entries, Payables Ageing overdue counts + `.xlsx` export, and idempotent `pre-item8b` migration.

## [1.7.0] - 2026-12-21

### Added
- **Item 7 — Business Logo on GST Invoice & Job Ticket**:
  - Added `logo_data_url` column to `settings` in `server/db.ts` with an idempotent `pre-item7` migration (`crm-pre-item7-YYYY-MM-DD.db` backup created before `ALTER TABLE` and preserved across backup pruning).
  - Added Admin-only `PUT /api/settings/logo` and `DELETE /api/settings/logo` endpoints in `server/routes/core.ts` validating PNG (`89 50 4E 47 0D 0A 1A 0A`) and JPEG (`FF D8 FF`) magic bytes and enforcing a 300 KB decoded image limit, and included `logo_data_url` in `GET /api/settings`.
  - Updated `trg_settings_au` in `server/db.ts` (`redactedLogoCheck`) so logo uploads/replacements/removals log `field_name = 'logo'` (`'logo updated'` / `'logo removed'`) with the logged-in `username` to `audit_log` and the Live Activity Log SSE stream, without ever storing base64 or `data:image` text in `audit_log`.
  - Added Admin-only logo upload (PNG/JPG, max 300 KB), white-background preview, and Remove confirmation dialog in `src/pages/AdminSettingsPage.tsx`.
  - Updated `PrintableJobDocuments.tsx` (`src/components/PrintableJobDocuments.tsx`) and `BusinessSettings` (`src/types.ts`) to render the logo top-left beside the `Balaji Enterprises` header on both the GST Tax Invoice and Job Ticket (`max-h-[25mm]`, preserving aspect ratio, white/black print styling in light and dark modes, identical layout when no logo is set, and `onError` fallback so failed loads show no broken-image icon).
  - Added automated test coverage in `tests/crm.test.ts` verifying Staff 403 restriction, header-byte & 300 KB checks, zero image data in `audit_log`/SSE across upload/replace/remove and settings saves, idempotent `pre-item7` migration, and printable invoice/ticket markup with and without a logo in dark mode.

## [1.6.0] - 2026-12-18

### Frontend Upgrade — Item 6: UI Polish, Toasts, Skeletons, Empty States, Consistent Status Colours, Dark Mode & Confirm Dialogs
- **Global Toast Notifications (`src/components/ToastProvider.tsx`, `src/main.tsx`)**:
  - Added app-wide toast notifications across Save, Update, Delete, Restore, and Print actions; success toasts auto-dismiss after 3 seconds while error toasts stay visible until manually closed.
- **Loading Skeletons (`src/components/Skeleton.tsx`)**:
  - Added animated grey placeholder skeletons (`CardsSkeleton`, `TableSkeleton`, `KanbanSkeleton`, `DetailSkeleton`) across Dashboard, Lists, Reports, Admin Settings, Import, Trash, Activity, Job Detail, Customer 360, and Vendor Detail pages.
- **Empty States (`src/components/EmptyState.tsx`)**:
  - Added friendly empty-state messages with a single clear action button across Job Orders, Customers, Receipts, Purchases, Vendors, Vendor Payments, Follow-ups, Reports, Trash, and Activity pages.
- **Consistent Status Colours (`src/utils/statusStyles.ts`, `src/components/StatusBadge.tsx`)**:
  - Unified job status badges and Kanban column colours across Board, Table, Job Detail, Customer 360, Dashboard, and Global Search (`Quote` = grey, `In Production` = blue, `Ready` = amber, `Delivered` = green, `Paid` = dark green) with both colour dot and text label.
- **Dark Mode & Print Guarantee (`src/App.tsx`, `src/index.css`, `src/components/PrintableJobDocuments.tsx`)**:
  - Added a top-bar Light/Dark theme toggle remembered in `localStorage` (`murugan_crm_theme`) with readable contrast across all screens, modals, and tables.
  - Extracted `PrintableJobDocuments` with zero `dark:` classes (`bg-white text-slate-900`) and `@media print` white/black overrides so printed Job Tickets and GST Tax Invoices always stay white background with black text.
- **Confirm Dialogs (`src/components/ConfirmDialog.tsx`)**:
  - Replaced browser `confirm()` alerts and added in-app `"Are you sure?"` confirmation modals naming the exact record for every soft delete and Trash restore.
- **Tests (`tests/crm.test.ts`)**:
  - Added Item 6 test verifying `PrintableJobDocuments` renders byte-for-byte identical white/black invoice & ticket markup with dark mode on vs off, `@media print` CSS guarantees, and consistent status colour definitions.

## [1.5.1] - 2026-12-17

### Frontend Upgrade — Item 5b: Date Filters, Totals & Filtered Exports on Job Orders and Purchases
- **Shared Filter, Totals & Filtered Export Utilities (`src/utils/listFilters.ts`, `src/utils/listExport.ts`)**:
  - Added date range presets (**This month**, **Last month**, **This financial year** Apr–Mar, **All time**), Job Orders / Purchases filtering excluding soft-deleted records, live totals computation, and client-side filtered CSV / Excel (`.xlsx`) generators with `DD-MM-YYYY` dates and `₹` lakh/crore grouping.
- **Job Orders (`src/pages/JobsPage.tsx`)**:
  - Added **From Date** / **To Date** pickers with quick preset buttons, **Job Date / Delivery Date** filter selector, **Status** dropdown (`All`, `Quote`, `In Production`, `Ready`, `Delivered`, `Paid`), **"Hide Quote jobs"** checkbox, and **"Clear filters"** reset button—persisting across **Board** and **Table** view switches.
  - Added live **Totals bar** above the Board/Table showing Filtered Jobs count, Amount (Before GST), Total GST, Grand Total, and Balance Due.
  - Updated Admin-only **CSV** and **Excel** exports to export only the currently filtered job rows.
- **Purchases (`src/pages/PurchasesPage.tsx`)**:
  - Added **From Date** / **To Date** pickers with the same quick preset buttons, **Paid / Unpaid** status dropdown, **"Clear filters"** button, live **Totals bar** (Filtered Bills, Total Before GST, Total GST, Grand Total, Unpaid Balance), and Admin-only filtered CSV / Excel exports.
- **Tests (`tests/crm.test.ts`)**:
  - Added Item 5b test verifying date presets, Job Date vs Delivery Date filtering, `Hide Quote jobs` and soft-delete exclusion in totals, Purchases filtering/totals, and filtered CSV/Excel exports.

## [1.5.0] - 2026-12-17

### Frontend Upgrade — Item 5: Admin-Only Reports & Ageing Page
- **Reports Page (`src/pages/ReportsPage.tsx`, `src/utils/reports.ts`, `src/App.tsx`, `src/types.ts`)**:
  - Added read-only **Reports** page (`#reports`, visible to **Admin** only) powered strictly by existing read-only endpoints (`GET /api/jobs`, `GET /api/customers`, `GET /api/purchases`, `GET /api/vendors`, `GET /api/settings`) with zero changes to server logic, tables, or audit triggers.
  - **Monthly P&L**: Supports **Financial Year (April–March)** and **Single Month** selection; computes Sales (before GST, excluding `Quote` jobs), Purchases (before GST), Gross Profit, and a month-by-month breakdown table with totals and empty state.
  - **GST Summary**: For a chosen month, displays GST collected on sales split into **CGST**, **SGST** (intra-state), and **IGST** (inter-state), GST paid on purchases, and the net difference, clearly labelled **"Summary for reference, not a GST return"**.
  - **Customer Receivables Ageing**: Per-customer unpaid job balances (excluding `Quote` jobs) split into `0–30`, `31–60`, `61–90`, and `90+` days counted from Delivery Date (or Job Date if blank) with a Total row; clicking any customer opens their **Customer 360** page (`#customers/<id>`).
  - **Vendor Payables Ageing**: Per-vendor unpaid purchase bill balances (`Bill Total − Linked Payments` on `Unpaid` bills) split into `0–30`, `31–60`, `61–90`, and `90+` days counted from Bill Date with a Total row; clicking any vendor opens that vendor (`#vendors/<id>`).
  - Excluded soft-deleted records across every figure, added plain-language calculation notes under each report heading, added empty states for zero-data periods, and wrapped tables in sideways-scrollable containers (`overflow-x-auto`) for mobile phone widths.
- **Vendor Detail Navigation (`src/pages/VendorsPage.tsx`, `src/App.tsx`)**:
  - Added `#vendors/<id>` hash routing and Vendor Detail view (contact/GSTIN summary, purchase bills, payments, Edit, History, and Admin Delete) so clicking a vendor in Reports or Vendors opens that vendor directly and persists on refresh.
- **Excel Export & Formatting (`src/utils/reportExport.ts`)**:
  - Added Admin-only **Export Excel** (`.xlsx`) buttons for all four reports using `exceljs` with `₹` Indian lakh/crore number formatting and `DD-MM-YYYY` dates.
- **Tests (`tests/crm.test.ts`)**:
  - Added Item 5 verification tests against a small known dataset checking Monthly P&L, GST Summary (CGST/SGST/IGST), Customer Receivables Ageing (including `delivery_date` -> `job_date` fallback), Vendor Payables Ageing, Quote job exclusion, soft-delete exclusion, and Excel workbook generation.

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
