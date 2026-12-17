import { withAuditActor } from './audit.ts';
import { closeDb, getDb } from './db.ts';
import { nowIST } from './utils/format.ts';

export function seedDatabase(options?: { force?: boolean }): { seeded: boolean } {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) as cnt FROM customers').get() as { cnt: number }).cnt;
  if (count > 0 && !options?.force) {
    return { seeded: false };
  }

  const now = nowIST();
  const adminUser = db.prepare("SELECT id, username FROM users WHERE role = 'Admin' ORDER BY id ASC LIMIT 1").get() as
    | { id: number; username: string }
    | undefined;
  const actor = adminUser ? { id: adminUser.id, username: adminUser.username } : { id: null, username: 'seed' };

  withAuditActor(db, actor, () => {
    if (options?.force) {
      db.exec(`
        DELETE FROM follow_ups;
        DELETE FROM vendor_payments;
        DELETE FROM purchases;
        DELETE FROM vendors;
        DELETE FROM customer_receipts;
        DELETE FROM job_orders;
        DELETE FROM customers;
      `);
    }

    // 1. 10 Mumbai Customers
    const insCust = db.prepare(
      `INSERT INTO customers (name, contact_person, phone, email, address, gstin, credit_terms_days, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const customersData = [
      ['Bombay Mithai House', 'Ramesh Gupta', '9820112233', 'orders@bombaymithai.in', 'Kalbadevi Road, Mumbai 400002', '27AAACB1234F1Z5', 30, 'Active', 'Gold foil sweet boxes & festive sleeves'],
      ['Shree Ganesh Jewellers', 'Kiran Shah', '9820445566', 'kiran@ganeshjewels.in', 'Zaveri Bazaar, Mumbai 400003', '27AABCS5678G1Z2', 15, 'Active', 'Velvet rigid box foil stamping & tags'],
      ['Arogya Herbals Pvt Ltd', 'Dr. Sneha Patil', '9819223344', 'purchase@arogyaherbals.in', 'Andheri East MIDC, Mumbai 400093', '27AAACA9012H1Z8', 45, 'Active', 'Bottle labels & mono cartons'],
      ['Vastra Boutique & Studio', 'Neha Kapoor', '9821334455', 'neha@vastrastudio.co', 'Bandra West, Mumbai 400050', '27AADCV3456J1Z1', 15, 'Active', 'Embossed visiting cards & hang tags'],
      ['Mahalaxmi Masala Co.', 'Prakash Desai', '9867445566', 'accounts@mahalaxmimasala.in', 'APMC Vashi, Navi Mumbai 400703', '27AABCM7890K1Z4', 30, 'Active', 'Spice carton printing + UV'],
      ['Lotus Diagnostic Centre', 'Dr. Amit Mehta', '9820998877', 'admin@lotusdiag.in', 'Dadar West, Mumbai 400028', '27AAECL2345L1Z9', 30, 'Active', 'Report folders & prescription pads'],
      ['Saffron Spice Kitchen', 'Farhan Shaikh', '9819556677', 'farhan@saffronkitchen.in', 'Lower Parel, Mumbai 400013', '', 7, 'Active', 'Takeaway menu cards & food labels'],
      ['Royal Wedding Cards', 'Vikram Jain', '9820778899', 'vikram@royalcards.in', 'Abdul Rehman Street, Mumbai 400003', '27ABKPR6789M1Z3', 15, 'Active', 'Copper & gold hot foil invitation stamping'],
      ['Kaveri Pharma Distributors', 'Sunil Nair', '9833667788', 'sunil@kaveripharma.in', 'Goregaon East, Mumbai 400063', '27AAACK1122N1Z7', 45, 'Lead', 'Trial batch labels quoted'],
      ['Horizon Real Estate', 'Pooja Malhotra', '9821990011', 'pooja@horizonrealty.in', 'Worli Sea Face, Mumbai 400018', '27AABCH4455P1Z6', 30, 'Inactive', 'Brochure & folder print buyer'],
    ] as const;

    const custIds: number[] = [];
    for (const c of customersData) {
      const info = insCust.run(...c, now, now);
      custIds.push(Number(info.lastInsertRowid));
    }

    // 2. 15 Job Orders
    const insJob = db.prepare(
      `INSERT INTO job_orders (job_no, job_date, customer_id, description, product_type, size, material, quantity, rate, amount, gst_percent, gst_amount, total, delivery_date, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const jobsSpec = [
      ['JOB-2026-0001', '2026-10-05', 0, '1kg Kaju Katli Gold Foil Sweet Boxes', 'Box', '9x9x2 in', '350 GSM Cyber XL Board', 2000, 18, 18, '2026-10-12', 'Paid', 'Gold foil + matte lamination'],
      ['JOB-2026-0002', '2026-10-14', 1, 'Jewellery Price Tags with Gold Foil', 'Foil Stamping', '50x30 mm', '400 GSM Black Card', 5000, 3.2, 18, '2026-10-19', 'Paid', 'Die cut + eyelet'],
      ['JOB-2026-0003', '2026-10-22', 2, 'Chyawanprash Waterproof Bottle Labels', 'Label', '180x65 mm', 'Matte PP Sticker', 10000, 2.5, 18, '2026-10-29', 'Delivered', 'Balance due'],
      ['JOB-2026-0004', '2026-11-02', 3, 'Embossed Gold Foil Visiting Cards', 'Visiting Card', '90x54 mm', '450 GSM Cotton Card', 1000, 7.5, 18, '2026-11-06', 'Paid', 'Two-side foil'],
      ['JOB-2026-0005', '2026-11-08', 4, 'Garam Masala 100g Mono Cartons', 'Box', '110x70x35 mm', '300 GSM Duplex', 8000, 4.8, 18, '2026-11-16', 'Delivered', 'Spot UV on logo'],
      ['JOB-2026-0006', '2026-11-14', 5, 'Pathology Report Presentation Folders', 'Other', '9.5x12.5 in', '300 GSM Art Card', 2500, 14, 12, '2026-11-22', 'Paid', 'Pocket die-cut'],
      ['JOB-2026-0007', '2026-11-20', 7, 'Royal Copper Foil Wedding Invites', 'Foil Stamping', '7x9 in', '350 GSM Imported Ivory', 600, 42, 18, '2026-11-28', 'Delivered', 'Includes envelope foil'],
      ['JOB-2026-0008', '2026-11-24', 0, 'Diwali Dryfruit Rigid Gift Sleeves', 'Foil Stamping', '12x4 in', '300 GSM Art Card', 1500, 11, 18, '2026-11-30', 'Ready', 'Awaiting dispatch'],
      ['JOB-2026-0009', '2026-11-28', 6, 'Takeaway Menu & QR Table Stickers', 'Label', 'A5 + 4x4 in', '170 GSM Art + Vinyl', 1000, 9.5, 18, '2026-12-04', 'Delivered', 'Cash customer'],
      ['JOB-2026-0010', '2026-12-01', 1, 'Ring Box Velvet Insert Foil Stamping', 'Foil Stamping', '60x60 mm', 'Client Box Stock', 1200, 12, 18, '2026-12-08', 'In Production', 'Job-work only'],
      ['JOB-2026-0011', '2026-12-03', 2, 'Herbal Oil 200ml Carton Boxes', 'Box', '55x55x160 mm', '350 GSM FBB', 4000, 7.2, 18, '2026-12-12', 'In Production', 'Press run underway'],
      ['JOB-2026-0012', '2026-12-05', 3, 'Garment Hang Tags with Rose Gold Foil', 'Foil Stamping', '50x90 mm', '400 GSM Textured', 3000, 4.5, 18, '2026-12-11', 'Ready', 'Packed in bundles'],
      ['JOB-2026-0013', '2026-12-07', 4, 'Turmeric 500g Pouch Foil Sticker Labels', 'Label', '100x140 mm', 'BOPP Gloss Sticker', 5000, 3.1, 18, '2026-12-14', 'In Production', 'Cylinder mounted'],
      ['JOB-2026-0014', '2026-12-09', 8, 'Pharma Vial Hologram Foil Labels', 'Label', '45x20 mm', 'Tamper Proof Vinyl', 10000, 1.4, 18, '2026-12-18', 'Quote', 'Awaiting sample approval'],
      ['JOB-2026-0015', '2026-12-10', 7, 'Silver Foil Reception Cards', 'Visiting Card', '5x7 in', '320 GSM Pearl Card', 400, 28, 18, '2026-12-16', 'Quote', 'Block making pending'],
    ] as const;

    const jobIds: { id: number; customerId: number; total: number }[] = [];
    for (const j of jobsSpec) {
      const amount = Math.round(j[7] * j[8] * 100) / 100;
      const gstAmt = Math.round(((amount * j[9]) / 100) * 100) / 100;
      const total = Math.round((amount + gstAmt) * 100) / 100;
      const info = insJob.run(
        j[0],
        j[1],
        custIds[j[2]],
        j[3],
        j[4],
        j[5],
        j[6],
        j[7],
        j[8],
        amount,
        j[9],
        gstAmt,
        total,
        j[10],
        j[11],
        j[12],
        now,
        now
      );
      jobIds.push({ id: Number(info.lastInsertRowid), customerId: custIds[j[2]], total });
    }

    // 3. Customer Receipts
    const insRcp = db.prepare(
      `INSERT INTO customer_receipts (receipt_no, job_id, customer_id, amount, receipt_date, mode, reference_no, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const receiptsSpec = [
      ['RCP-2026-0001', 0, jobIds[0].total, '2026-10-13', 'Bank', 'NEFT-881201', 'Full settlement'],
      ['RCP-2026-0002', 1, jobIds[1].total, '2026-10-20', 'UPI', 'UPI-401298', 'Full payment'],
      ['RCP-2026-0003', 2, 15000, '2026-10-23', 'Bank', 'IMPS-552019', 'Advance received'],
      ['RCP-2026-0004', 3, jobIds[3].total, '2026-11-06', 'UPI', 'UPI-663412', 'Paid on delivery'],
      ['RCP-2026-0005', 4, 25000, '2026-11-10', 'Cheque', 'CHQ-009211', 'Part payment'],
      ['RCP-2026-0006', 5, jobIds[5].total, '2026-11-23', 'Bank', 'NEFT-990123', 'Cleared'],
      ['RCP-2026-0007', 6, 15000, '2026-11-21', 'Cash', 'CASH-1121', 'Advance cash'],
      ['RCP-2026-0008', 8, 5000, '2026-11-29', 'Cash', 'CASH-1129', 'Advance'],
      ['RCP-2026-0009', 9, 8000, '2026-12-02', 'UPI', 'UPI-991002', 'Booking advance'],
    ] as const;
    for (const r of receiptsSpec) {
      const job = jobIds[r[1]];
      insRcp.run(r[0], job.id, job.customerId, r[2], r[3], r[4], r[5], r[6], now, now);
    }

    // 4. 8 Mumbai Vendors
    const insVend = db.prepare(
      `INSERT INTO vendors (name, contact, phone, gstin, category, opening_payable, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const vendorsSpec = [
      ['Chheda Paper Mart', 'Suresh Chheda', '9820123456', '27AABCC1234D1Z1', 'Paper', 12000, 'Art card, duplex & ivory boards (Girgaon)'],
      ['Kiran Hot Stamping Foils', 'Kiran Parekh', '9821234567', '27AADCK2345E1Z8', 'Foil', 4500, 'Gold, silver, copper & holographic foil rolls'],
      ['Metro Printing Inks', 'Imran Ansari', '9819345678', '27AAECM3456F1Z4', 'Ink', 0, 'Offset CMYK & metallic Pantone inks'],
      ['Precision Brass & Magnesium Dies', 'Harish Patel', '9820456789', '27ABDFP4567G1Z2', 'Plates', 3000, 'Etched brass/magnesium embossing & foil blocks'],
      ['Perfect Die-Cut & Lamination', 'Mahesh Pawar', '9867567890', '', 'Job Work', 0, 'Thermal lamination & die-punching'],
      ['Navneet Packaging Supplies', 'Deepak Jain', '9833678901', '27AAACN5678H1Z9', 'Paper', 0, 'Corrugated outer cartons & tape'],
      ['Apex CTP Plates & Prepress', 'Nitin Sawant', '9820789012', '27AAECA6789J1Z5', 'Plates', 2500, 'Thermal CTP offset plates'],
      ['Shivam Tempo & Courier', 'Raju Yadav', '9819890123', '', 'Transport', 0, 'Local Mumbai delivery tempo'],
    ] as const;
    const vendIds: number[] = [];
    for (const v of vendorsSpec) {
      const info = insVend.run(...v, now, now);
      vendIds.push(Number(info.lastInsertRowid));
    }

    // 5. Sample Purchases
    const insPur = db.prepare(
      `INSERT INTO purchases (purchase_date, vendor_id, item, category, quantity, rate, amount, gst_percent, gst_amount, total, bill_no, payment_status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const purSpec = [
      ['2026-10-03', 0, '350 GSM Cyber XL Board (Reams)', 'Paper', 25, 3800, 12, 'CPM/26/401', 'Paid', 'Sweet box board'],
      ['2026-10-12', 1, 'Gold Metallic Hot Foil Rolls (25in)', 'Foil', 18, 1650, 18, 'KHS/118', 'Paid', 'High gloss gold foil'],
      ['2026-11-01', 3, 'Etched Brass Foil Stamping Dies', 'Plates', 6, 2200, 18, 'PBM/092', 'Paid', 'Wedding & jewellery blocks'],
      ['2026-11-12', 2, 'CMYK Offset Ink & Metallic Gold Ink', 'Ink', 10, 1450, 18, 'MPI/334', 'Unpaid', 'Net 30'],
      ['2026-11-25', 0, '300 GSM Art Card & Ivory Sheets', 'Paper', 30, 3200, 12, 'CPM/26/589', 'Unpaid', 'November bulk restock'],
      ['2026-12-02', 6, 'Thermal CTP Plates (Box of 50)', 'Plates', 4, 5400, 18, 'ACTP/712', 'Unpaid', 'December plate stock'],
      ['2026-12-06', 1, 'Copper & Rose Gold Foil Rolls', 'Foil', 12, 1850, 18, 'KHS/209', 'Unpaid', 'Hang tag & invite jobs'],
    ] as const;
    const purIds: { id: number; vendorId: number; total: number }[] = [];
    for (const p of purSpec) {
      const amount = Math.round(p[4] * p[5] * 100) / 100;
      const gstAmt = Math.round(((amount * p[6]) / 100) * 100) / 100;
      const total = Math.round((amount + gstAmt) * 100) / 100;
      const info = insPur.run(
        p[0],
        vendIds[p[1]],
        p[2],
        p[3],
        p[4],
        p[5],
        amount,
        p[6],
        gstAmt,
        total,
        p[7],
        p[8],
        p[9],
        now,
        now
      );
      purIds.push({ id: Number(info.lastInsertRowid), vendorId: vendIds[p[1]], total });
    }

    // 6. Vendor Payments
    const insVP = db.prepare(
      `INSERT INTO vendor_payments (vendor_id, purchase_id, amount, payment_date, mode, reference_no, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insVP.run(purIds[0].vendorId, purIds[0].id, purIds[0].total, '2026-10-18', 'Bank', 'NEFT-441100', 'Bill CPM/26/401 settled', now, now);
    insVP.run(purIds[1].vendorId, purIds[1].id, purIds[1].total, '2026-10-25', 'UPI', 'UPI-771209', 'Bill KHS/118 paid', now, now);
    insVP.run(purIds[2].vendorId, purIds[2].id, purIds[2].total, '2026-11-10', 'Bank', 'IMPS-330122', 'Die blocks paid', now, now);
    insVP.run(purIds[4].vendorId, purIds[4].id, 40000, '2026-12-04', 'Bank', 'NEFT-901122', 'Part payment to Chheda Paper Mart', now, now);

    // 7. Follow-ups (including today's due tasks)
    const today = now.slice(0, 10);
    const insFU = db.prepare(
      `INSERT INTO follow_ups (customer_id, job_id, title, due_date, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insFU.run(custIds[2], jobIds[2].id, 'Follow up balance payment for Chyawanprash Labels', today, 'Pending', 'Call Dr. Sneha after 3 PM', now, now);
    insFU.run(custIds[8], jobIds[13].id, 'Confirm Pharma Hologram Label sample approval', today, 'Pending', 'Send courier proof', now, now);
    insFU.run(custIds[0], jobIds[7].id, 'Schedule tempo dispatch for Diwali Gift Sleeves', today, 'Pending', 'Call Ramesh before noon', now, now);
    insFU.run(custIds[4], jobIds[4].id, 'Collect remaining cheque for Garam Masala Cartons', '2026-12-12', 'Pending', 'APMC Vashi', now, now);
    insFU.run(custIds[1], jobIds[1].id, 'Send GST invoice copy for Jewellery Tags', '2026-10-20', 'Done', 'Sent on WhatsApp', now, now);
  });

  return { seeded: true };
}

// Allow running directly via `npm run seed`
const isDirect = process.argv[1] && process.argv[1].endsWith('seed.ts');
if (isDirect) {
  const force = process.argv.includes('--force');
  const res = seedDatabase({ force });
  console.log(
    res.seeded
      ? 'Seeded Murugan Enterprise CRM (10 customers, 15 jobs, 8 vendors, sample receipts, purchases, payments & follow-ups).'
      : 'Database already has customers. Run with --force (`npm run seed -- --force`) to reset and re-seed sample data.'
  );
  closeDb();
}
