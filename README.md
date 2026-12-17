# Murugan Enterprise — Printing & Foil-Stamping CRM

A **100% local, offline-first CRM and job-management web app** built for **Murugan Enterprise, Mumbai**.
Runs at `http://localhost:3000` (and on your phone over the same Wi-Fi), stores all data in `./data/crm.db` (SQLite), and automatically records every create, update, soft-delete, restore, and Excel import in an audit trail.

---

## Prerequisites
- **Node.js 22.5+** (built-in `node:sqlite`; tested on Node `v26.14.0`). No separate database server required.

---

## Quick Start (Windows PowerShell)

1. **Open the `murugan-crm` folder:**
   ```powershell
   cd "murugan-crm"
   ```
2. **Install packages:**
   ```powershell
   npm install
   ```
   *(If Windows PowerShell blocks `npm`, run `npm.cmd install` or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.)*
3. **Seed sample Mumbai printing data (10 customers, 15 jobs, 8 vendors, receipts, purchases & follow-ups):**
   ```powershell
   npm run seed
   ```
4. **Start the app:**
   ```powershell
   npm run dev
   ```
5. **Open in browser:**
   - **On this PC:** `http://localhost:3000`
   - **On your phone (same Wi-Fi):** use the `Phone: http://<your-IP>:3000` link printed in the terminal.

### Default Login Accounts
- **Admin** (full access, delete, restore, export, Excel import, backups, users): `admin` / `admin123`
- **Staff** (enter and edit records only): `staff` / `staff123`

*(Change default passwords inside **Backups & Users** after first login.)*

---

## Other Useful Commands
- `npm run lint` — Check TypeScript types (`tsc --noEmit`).
- `npm test` — Run automated backend, audit-trigger, SSE, Excel import/export, and backup tests.
- `npm run build` — Build frontend bundle to `dist/` for production (`npm start`).
- `npm run seed -- --force` — Reset business tables and re-seed fresh sample data.

---

## Folder Structure
```text
murugan-crm/
├── data/
│   └── crm.db                  # SQLite database (auto-created on startup)
├── backups/                    # Automatic daily crm.db backups (keeps newest 30)
├── import/                     # Place your Excel master workbook (.xlsx) here
├── server/
│   ├── index.ts                # HTTP server, Vite dev middleware, LAN IP printer, backup timer
│   ├── app.ts                  # Express app wiring
│   ├── db.ts                   # SQLite schema + automatic AFTER INSERT/UPDATE/DELETE triggers
│   ├── auth.ts                 # bcrypt verification, HTTP-only session cookies, Admin/Staff guards
│   ├── audit.ts                # Actor context transaction wrapper + SSE live broadcaster
│   ├── backup.ts               # Daily SQLite backup & 30-file retention
│   ├── seed.ts                 # Sample data seeder (`npm run seed`)
│   ├── utils/format.ts         # GSTIN validator, DD-MM-YYYY / IST helpers, INR formatter
│   └── routes/
│       ├── auth.ts             # Login, logout, user management
│       ├── core.ts             # Customers, jobs, receipts, vendors, purchases, payments, follow-ups, audit, trash
│       └── dashboardAndExcel.ts# Dashboard KPIs, Excel import wizard, CSV/XLSX export, backups
├── src/
│   ├── components/             # Modal, HistoryModal (before/after diff), ExportButtons
│   ├── pages/                  # Dashboard, Customers, Jobs, Receipts, Vendors, Purchases,
│   │                           # VendorPayments, FollowUps, Activity (SSE), Trash, Import, AdminSettings
│   ├── App.tsx                 # Sidebar navigation & auth shell
│   ├── types.ts                # Shared TypeScript interfaces
│   └── utils/                  # Indian formatters (`₹` lakh/crore, DD-MM-YYYY) & fetch wrapper
├── tests/crm.test.ts           # Automated verification suite across all 4 phases
├── CHANGELOG.md
├── PROJECT_STATUS.md
└── README.md
```
