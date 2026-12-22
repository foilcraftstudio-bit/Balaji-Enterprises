# Project Status — Murugan Enterprise CRM

Last updated: 2026-12-22

## Done
- [x] SQLite database (`./data/crm.db`) with automatic audit triggers (`INSERT`, `UPDATE`, `SOFT DELETE`, `RESTORE`)
- [x] bcrypt authentication & HTTP-only sessions (`Admin` and `Staff` roles)
- [x] Customers, Job Orders, Customer Receipts, Vendors, Purchases, Vendor Payments, Follow-ups
- [x] Sample data seeder (`npm run seed`: 10 customers, 15 jobs, 8 vendors, receipts, purchases, payments, follow-ups)
- [x] Live Activity Log via Server-Sent Events (`/api/activity/stream`) with filters
- [x] Record History modal with field-by-field before/after diff
- [x] Soft delete across all modules + Admin Trash & Restore
- [x] Dashboard with Month / Year / Customer / Vendor filters, GST summary, and P&L
- [x] Excel Import from `./import/` (inspect columns -> approve mapping -> preview & duplicate check -> single audit entry)
- [x] CSV and Excel exports for audit log and all CRM modules (Admin)
- [x] Daily automatic SQLite backup to `./backups/` (keeps last 30) + manual backup & download
- [x] Indian formatting (`₹` lakh/crore grouping, `DD-MM-YYYY`, 15-char GSTIN validation)
- [x] Responsive UI usable on phone via local Wi-Fi IP
- [x] UI Upgrade Item 1: Kanban job board + Table toggle (`JobsPage.tsx`), URL hash persistence across F5 refresh (`App.tsx`), per-user view memory (`localStorage`), 60-day filter on Delivered/Paid, mobile status dropdown, optimistic revert on save error
- [x] UI Upgrade Item 2: Top-bar Global Search (`GlobalSearch.tsx` — customer name, job no., phone, grouped results, no trash items) + `+ New Job` quick button (`JobFormModal.tsx`), responsive on mobile
- [x] UI Upgrade Item 3: Customer 360 page (`Customer360Page.tsx` — contact details, GSTIN, summary cards, jobs with empty state, receipts, follow-ups, change history timeline, Edit / `+ New Job` / `+ Follow-up` buttons, `#customers/<id>` hash routing)
- [x] UI Upgrade Item 4: Job Detail page (`#jobs/<id>`, `JobDetailPage.tsx`), printable A4 Job Ticket (no prices), printable A4 GST Invoice (`Balaji Enterprises`, FY `INV/YY-YY/0001` assigned on first Print Invoice click and Admin-locked, CGST+SGST vs IGST via Place of Supply, amount in Indian words, CA note), Admin Business & GST Invoice Settings (`settings` table, `GET/PUT /api/settings`), and idempotent `pre-item4` migration backup (`backups/crm-pre-item4-2026-12-16.db`)
- [x] UI Upgrade Item 5: Admin-only read-only **Reports** page (`#reports`, `ReportsPage.tsx`, `src/utils/reports.ts`, `src/utils/reportExport.ts`) with Monthly P&L (FY Apr–Mar & single month, Quotes excluded), GST Summary (CGST/SGST/IGST & `"Summary for reference, not a GST return"`), Customer Receivables Ageing (clicks to Customer 360), Vendor Payables Ageing (clicks to `#vendors/<id>` in `VendorsPage.tsx`), Admin-only `.xlsx` exports, plain-language calculation notes, empty states, and Item 5 tests (using existing endpoints only; no server/schema/trigger changes)
- [x] UI Upgrade Item 5b: Date filters (`This month`, `Last month`, `This financial year`, `All time`, custom From/To), Job Date / Delivery Date switch, Status & `Hide Quote jobs` filters, live Totals bars, and Admin-only filtered CSV/Excel exports on **Job Orders** (`JobsPage.tsx`, shared across Board & Table) and **Purchases** (`PurchasesPage.tsx`), backed by `src/utils/listFilters.ts`, `src/utils/listExport.ts`, and Item 5b tests (no server/schema/trigger changes)
- [x] UI Upgrade Item 6: Frontend-only UI Polish (`ToastProvider.tsx` 3s success / persistent error, `Skeleton.tsx` loading skeletons, `EmptyState.tsx` with action button, `StatusBadge.tsx` + `statusStyles.ts` consistent colours with text labels, top-bar Dark Mode toggle remembered in `localStorage`, `PrintableJobDocuments.tsx` + `@media print` white/black invoice guarantee, `ConfirmDialog.tsx` on all deletes & restores, and Item 6 printed-invoice dark-mode test)
- [x] UI Upgrade Item 7: Business Logo on GST Invoice & Job Ticket (`settings.logo_data_url` + idempotent `pre-item7` backup, Admin-only `PUT`/`DELETE /api/settings/logo` with PNG/JPG header-byte & 300 KB checks, redacted `'logo'` audit logging with `username` & SSE Live Activity Log, `AdminSettingsPage.tsx` upload/preview/remove UI, `PrintableJobDocuments.tsx` top-left 25 mm max logo with `onError` fallback & dark-mode print safety, and automated tests)
- [x] UI Upgrade Item 8b: Vendor Payment Alerts (`settings` 5 integer threshold columns + idempotent `pre-item8b` backup, Admin-only validation & independent settings-group saving + `trg_settings_au` audit logging, plain-language threshold controls in `AdminSettingsPage.tsx`, shared `vendorAlerts.ts` helper, `PurchasesPage.tsx` days/Due soon/Overdue/180-day GST credit risk badges & filter, `DashboardPage.tsx` clickable due-soon/overdue cards, Vendor Payables Ageing `Overdue Bills` column + Excel export in `reports.ts`/`ReportsPage.tsx`/`reportExport.ts`, and automated tests)
- [x] UI Upgrade Item 8: Daily Expense Tracking & Recurring Expenses (`expense_categories`, `expense_templates`, `expenses` + idempotent `pre-item8` backup & triggers, 11 new endpoints with pre-GST `Amount` & validation, `ExpensesPage.tsx` fast entry + Due this month + recurring templates + category P&L/hide controls, `DashboardPage.tsx` expense & recurring cards, `ReportsPage.tsx` Monthly Expenses by Category report + Operating Expenses & Net Profit in Monthly P&L + GST Summary note, `.xlsx`/CSV exports, and automated tests)
- [x] UI Upgrade Item 9: Inventory / Stock Tracking (`stock_types`, `stock_units`, `stock_items`, `stock_movements` + idempotent `pre-item9` backup & triggers, 14 endpoints with computed stock, negative-stock block, Admin-only reorder level, and no hard deletes, `StockPage.tsx` + movement ledger + `"Linked bill deleted"` handling + `"Set reorder level"` badge + types/units manager, `DashboardPage.tsx` Low stock & no-reorder-level card, `ReportsPage.tsx` Stock Summary report + Excel/CSV exports, and automated tests)

## In Progress
- [ ] User's master Excel workbook import (waiting for `.xlsx` file to be placed in `./import/`)

## Pending
- [ ] UI Upgrade Item 9 complete; awaiting user verification (after app restart) before Item 10
- [ ] Initialize Git repository (`git init` + initial commit) once Git is installed on the PC

## Known Bugs / Notes
- Git (`git`) is not currently installed on this Windows machine, so git initialization/commits must be run after installing Git.
- On Windows PowerShell with script execution restricted, run `npm.cmd` (e.g., `npm.cmd run dev`) or enable `RemoteSigned` once.
