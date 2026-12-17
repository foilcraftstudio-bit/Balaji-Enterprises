# Project Status — Murugan Enterprise CRM

Last updated: 2026-12-16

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

## In Progress
- [ ] User's master Excel workbook import (waiting for `.xlsx` file to be placed in `./import/`)

## Pending
- [ ] UI Upgrade Items 5–6 (awaiting approval after Item 4 verification: Reports + Ageing, UI Polish + Dark Mode)
- [ ] Initialize Git repository (`git init` + initial commit) once Git is installed on the PC

## Known Bugs / Notes
- Git (`git`) is not currently installed on this Windows machine, so git initialization/commits must be run after installing Git.
- On Windows PowerShell with script execution restricted, run `npm.cmd` (e.g., `npm.cmd run dev`) or enable `RemoteSigned` once.
