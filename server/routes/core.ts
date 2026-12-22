import express, { type Request } from 'express';
import { withAuditActor, registerSseClient } from '../audit.ts';
import { requireAdmin, requireAuth } from '../auth.ts';
import { getDb, TRACKED_TABLES } from '../db.ts';
import { nowIST, parseToIsoDate, todayISO, validateGSTIN } from '../utils/format.ts';

export const coreRouter = express.Router();
coreRouter.use(requireAuth);

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function actorOf(req: Request) {
  return { id: req.user?.id ?? null, username: req.user?.username ?? 'system' };
}

function nextCode(
  prefix: string,
  table: string,
  column: string,
  pad = 4
): string {
  const db = getDb();
  const rows = db
    .prepare(`SELECT ${column} as code FROM ${table} WHERE ${column} LIKE ?`)
    .all(`${prefix}%`) as Array<{ code: string }>;
  let maxNum = 0;
  for (const r of rows) {
    const num = parseInt(String(r.code || '').slice(prefix.length), 10);
    if (!Number.isNaN(num) && num > maxNum) maxNum = num;
  }
  return `${prefix}${String(maxNum + 1).padStart(pad, '0')}`;
}

function getFinancialYearTag(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  const yy1 = String(startYear % 100).padStart(2, '0');
  const yy2 = String(endYear % 100).padStart(2, '0');
  return `${yy1}-${yy2}`;
}

function isValidStateCode(code: unknown): code is string {
  return typeof code === 'string' && /^(0[1-9]|[12][0-9]|3[0-8]|97)$/.test(code.trim());
}

const VALID_CUSTOMER_STATUSES = new Set(['Lead', 'Active', 'Inactive']);
const VALID_PRODUCT_TYPES = new Set(['Visiting Card', 'Box', 'Label', 'Foil Stamping', 'Other']);
const VALID_JOB_STATUSES = new Set(['Quote', 'In Production', 'Ready', 'Delivered', 'Paid']);
const VALID_PAY_MODES = new Set(['Cash', 'UPI', 'Bank', 'Cheque']);
const VALID_PURCHASE_STATUSES = new Set(['Paid', 'Unpaid']);
const VALID_FOLLOWUP_STATUSES = new Set(['Pending', 'Done']);
const VALID_TABLES = new Set(TRACKED_TABLES.map((t) => t.table));

// ============================================================
// 1. CUSTOMERS
// ============================================================
coreRouter.get('/customers', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*,
        COALESCE((SELECT COUNT(*) FROM job_orders j WHERE j.customer_id = c.id AND j.deleted_at IS NULL), 0) as total_jobs,
        COALESCE((SELECT SUM(j.total) FROM job_orders j WHERE j.customer_id = c.id AND j.deleted_at IS NULL), 0) as total_billed,
        COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.customer_id = c.id AND r.deleted_at IS NULL), 0) as total_received
       FROM customers c
       WHERE c.deleted_at IS NULL
       ORDER BY c.id DESC`
    )
    .all()
    .map((c: any) => ({
      ...c,
      balance_due: Math.max(0, round2(c.total_billed - c.total_received)),
    }));
  res.json(rows);
});

coreRouter.post('/customers', (req, res) => {
  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Customer name is required.' });

  const gstCheck = validateGSTIN(b.gstin);
  if (!gstCheck.valid) return res.status(400).json({ error: gstCheck.error });

  const creditDays = b.credit_terms_days !== undefined && b.credit_terms_days !== '' ? Number(b.credit_terms_days) : 30;
  if (!Number.isInteger(creditDays) || creditDays < 0 || creditDays > 365) {
    return res.status(400).json({ error: 'Credit terms must be a whole number between 0 and 365 days.' });
  }

  const status = typeof b.status === 'string' && VALID_CUSTOMER_STATUSES.has(b.status) ? b.status : 'Active';
  const now = nowIST();
  const db = getDb();

  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO customers (name, contact_person, phone, email, address, gstin, credit_terms_days, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        String(b.contact_person || '').trim(),
        String(b.phone || '').trim(),
        String(b.email || '').trim(),
        String(b.address || '').trim(),
        gstCheck.value,
        creditDays,
        status,
        String(b.notes || '').trim(),
        now,
        now
      );
    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id });
});

coreRouter.put('/customers/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Customer not found.' });

  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : existing.name;
  if (!name) return res.status(400).json({ error: 'Customer name is required.' });

  const gstCheck = validateGSTIN(b.gstin !== undefined ? b.gstin : existing.gstin);
  if (!gstCheck.valid) return res.status(400).json({ error: gstCheck.error });

  const creditDays =
    b.credit_terms_days !== undefined && b.credit_terms_days !== ''
      ? Number(b.credit_terms_days)
      : existing.credit_terms_days;
  if (!Number.isInteger(creditDays) || creditDays < 0 || creditDays > 365) {
    return res.status(400).json({ error: 'Credit terms must be a whole number between 0 and 365 days.' });
  }

  const status = typeof b.status === 'string' && VALID_CUSTOMER_STATUSES.has(b.status) ? b.status : existing.status;

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE customers SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, gstin = ?, credit_terms_days = ?, status = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      name,
      b.contact_person !== undefined ? String(b.contact_person).trim() : existing.contact_person,
      b.phone !== undefined ? String(b.phone).trim() : existing.phone,
      b.email !== undefined ? String(b.email).trim() : existing.email,
      b.address !== undefined ? String(b.address).trim() : existing.address,
      gstCheck.value,
      creditDays,
      status,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.delete('/customers/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Customer not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE customers SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 2. JOB ORDERS
// ============================================================
coreRouter.get('/jobs', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT j.*, c.name as customer_name, c.phone as customer_phone, c.gstin as customer_gstin,
        COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.job_id = j.id AND r.deleted_at IS NULL), 0) as amount_paid
       FROM job_orders j
       JOIN customers c ON c.id = j.customer_id
       WHERE j.deleted_at IS NULL
       ORDER BY j.job_date DESC, j.id DESC`
    )
    .all()
    .map((j: any) => ({
      ...j,
      balance_due: Math.max(0, round2(j.total - j.amount_paid)),
    }));
  res.json(rows);
});

coreRouter.post('/jobs', (req, res) => {
  const b = req.body || {};
  const db = getDb();

  const customerId = Number(b.customer_id);
  const customer = db.prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL').get(customerId);
  if (!customer) return res.status(400).json({ error: 'Please select a valid active customer.' });

  const description = typeof b.description === 'string' ? b.description.trim() : '';
  if (!description) return res.status(400).json({ error: 'Job description is required.' });

  const jDate = parseToIsoDate(b.job_date || todayISO(), 'Job Date');
  if (jDate.error) return res.status(400).json({ error: jDate.error });

  const dDate = parseToIsoDate(b.delivery_date || jDate.value, 'Delivery Date');
  if (dDate.error) return res.status(400).json({ error: dDate.error });

  const qty = Number(b.quantity);
  const rate = Number(b.rate);
  const gstPct = b.gst_percent !== undefined && b.gst_percent !== '' ? Number(b.gst_percent) : 18;
  if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Quantity must be greater than 0.' });
  if (!Number.isFinite(rate) || rate < 0) return res.status(400).json({ error: 'Rate must be 0 or greater.' });
  if (!Number.isFinite(gstPct) || gstPct < 0 || gstPct > 28) {
    return res.status(400).json({ error: 'GST % must be between 0 and 28.' });
  }

  const productType = VALID_PRODUCT_TYPES.has(b.product_type) ? b.product_type : 'Visiting Card';
  const status = VALID_JOB_STATUSES.has(b.status) ? b.status : 'Quote';
  const amount = round2(qty * rate);
  const gstAmount = round2((amount * gstPct) / 100);
  const total = round2(amount + gstAmount);
  const year = jDate.value.slice(0, 4);
  const jobNo =
    typeof b.job_no === 'string' && b.job_no.trim()
      ? b.job_no.trim()
      : nextCode(`JOB-${year}-`, 'job_orders', 'job_no');
  const now = nowIST();

  const existingJobNo = db.prepare('SELECT id FROM job_orders WHERE job_no = ?').get(jobNo);
  if (existingJobNo) return res.status(409).json({ error: `Job number ${jobNo} already exists.` });

  const hsnSac = typeof b.hsn_sac === 'string' ? b.hsn_sac.trim().slice(0, 16) : '';
  const placeOfSupply =
    typeof b.place_of_supply === 'string' && b.place_of_supply.trim()
      ? b.place_of_supply.trim()
      : '';
  if (placeOfSupply && !isValidStateCode(placeOfSupply)) {
    return res.status(400).json({ error: 'Place of supply must be a valid 2-digit Indian GST state code (e.g., 27).' });
  }

  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO job_orders (job_no, invoice_no, hsn_sac, place_of_supply, job_date, customer_id, description, product_type, size, material, quantity, rate, amount, gst_percent, gst_amount, total, delivery_date, status, notes, created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        jobNo,
        hsnSac,
        placeOfSupply,
        jDate.value,
        customerId,
        description,
        productType,
        String(b.size || '').trim(),
        String(b.material || '').trim(),
        qty,
        rate,
        amount,
        gstPct,
        gstAmount,
        total,
        dDate.value,
        status,
        String(b.notes || '').trim(),
        now,
        now
      );
    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id, job_no: jobNo });
});

coreRouter.put('/jobs/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM job_orders WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Job order not found.' });

  const b = req.body || {};
  const customerId = b.customer_id !== undefined ? Number(b.customer_id) : existing.customer_id;
  const customer = db.prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL').get(customerId);
  if (!customer) return res.status(400).json({ error: 'Please select a valid active customer.' });

  const description = typeof b.description === 'string' ? b.description.trim() : existing.description;
  if (!description) return res.status(400).json({ error: 'Job description is required.' });

  const jDate = parseToIsoDate(b.job_date ?? existing.job_date, 'Job Date');
  if (jDate.error) return res.status(400).json({ error: jDate.error });

  const dDate = parseToIsoDate(b.delivery_date ?? existing.delivery_date, 'Delivery Date');
  if (dDate.error) return res.status(400).json({ error: dDate.error });

  const qty = b.quantity !== undefined ? Number(b.quantity) : existing.quantity;
  const rate = b.rate !== undefined ? Number(b.rate) : existing.rate;
  const gstPct = b.gst_percent !== undefined ? Number(b.gst_percent) : existing.gst_percent;
  if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Quantity must be greater than 0.' });
  if (!Number.isFinite(rate) || rate < 0) return res.status(400).json({ error: 'Rate must be 0 or greater.' });
  if (!Number.isFinite(gstPct) || gstPct < 0 || gstPct > 28) {
    return res.status(400).json({ error: 'GST % must be between 0 and 28.' });
  }

  const productType = VALID_PRODUCT_TYPES.has(b.product_type) ? b.product_type : existing.product_type;
  const status = VALID_JOB_STATUSES.has(b.status) ? b.status : existing.status;
  const amount = round2(qty * rate);
  const gstAmount = round2((amount * gstPct) / 100);
  const total = round2(amount + gstAmount);

  const hsnSac = b.hsn_sac !== undefined ? String(b.hsn_sac || '').trim().slice(0, 16) : existing.hsn_sac || '';
  const placeOfSupply =
    b.place_of_supply !== undefined ? String(b.place_of_supply || '').trim() : existing.place_of_supply || '';
  if (placeOfSupply && !isValidStateCode(placeOfSupply)) {
    return res.status(400).json({ error: 'Place of supply must be a valid 2-digit Indian GST state code (e.g., 27).' });
  }

  let nextInvoiceNo: string | null = existing.invoice_no ?? null;
  if (b.invoice_no !== undefined) {
    const candidate = b.invoice_no === null ? '' : String(b.invoice_no).trim();
    if (existing.invoice_no) {
      if (candidate !== existing.invoice_no) {
        if (req.user?.role !== 'Admin') {
          return res.status(403).json({
            error: 'Invoice number is locked after assignment. Only Admin can change it.',
          });
        }
        if (!candidate || candidate.length > 16) {
          return res.status(400).json({ error: 'Invoice number must be 1 to 16 characters.' });
        }
        const dup = db
          .prepare('SELECT id FROM job_orders WHERE invoice_no = ? AND id != ?')
          .get(candidate, id);
        if (dup) {
          return res.status(409).json({ error: `Invoice number ${candidate} is already assigned to another job.` });
        }
        nextInvoiceNo = candidate;
      }
    } else if (candidate) {
      if (candidate.length > 16) {
        return res.status(400).json({ error: 'Invoice number must be at most 16 characters.' });
      }
      const dup = db
        .prepare('SELECT id FROM job_orders WHERE invoice_no = ? AND id != ?')
        .get(candidate, id);
      if (dup) {
        return res.status(409).json({ error: `Invoice number ${candidate} is already assigned to another job.` });
      }
      nextInvoiceNo = candidate;
    }
  }

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE job_orders SET invoice_no = ?, hsn_sac = ?, place_of_supply = ?, job_date = ?, customer_id = ?, description = ?, product_type = ?, size = ?, material = ?, quantity = ?, rate = ?, amount = ?, gst_percent = ?, gst_amount = ?, total = ?, delivery_date = ?, status = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextInvoiceNo,
      hsnSac,
      placeOfSupply,
      jDate.value,
      customerId,
      description,
      productType,
      b.size !== undefined ? String(b.size).trim() : existing.size,
      b.material !== undefined ? String(b.material).trim() : existing.material,
      qty,
      rate,
      amount,
      gstPct,
      gstAmount,
      total,
      dDate.value,
      status,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.post('/jobs/:id/assign-invoice', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();

  const existing = db
    .prepare('SELECT id, invoice_no FROM job_orders WHERE id = ? AND deleted_at IS NULL')
    .get(id) as { id: number; invoice_no: string | null } | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Job order not found.' });
  }
  if (existing.invoice_no) {
    return res.json({ invoice_no: existing.invoice_no, assigned: false });
  }

  const fyTag = getFinancialYearTag(todayISO());
  const prefix = `INV/${fyTag}/`;

  const result = withAuditActor(db, actorOf(req), () => {
    const current = db
      .prepare('SELECT invoice_no FROM job_orders WHERE id = ? AND deleted_at IS NULL')
      .get(id) as { invoice_no: string | null } | undefined;
    if (!current) {
      throw new Error('Job order not found.');
    }
    if (current.invoice_no) {
      return { invoice_no: current.invoice_no, assigned: false };
    }

    const rows = db
      .prepare('SELECT invoice_no FROM job_orders WHERE invoice_no LIKE ?')
      .all(`${prefix}%`) as Array<{ invoice_no: string }>;
    let maxSeq = 0;
    for (const r of rows) {
      const num = parseInt(String(r.invoice_no || '').slice(prefix.length), 10);
      if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
    }

    const assignedNo = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
    if (assignedNo.length > 16) {
      throw new Error('Generated invoice number exceeds 16 characters.');
    }

    db.prepare('UPDATE job_orders SET invoice_no = ?, updated_at = ? WHERE id = ?').run(
      assignedNo,
      nowIST(),
      id
    );
    return { invoice_no: assignedNo, assigned: true };
  });

  res.json(result);
});

coreRouter.delete('/jobs/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM job_orders WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Job order not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE job_orders SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 3. CUSTOMER RECEIPTS
// ============================================================
coreRouter.get('/receipts', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT r.*, j.job_no, j.description as job_description, j.total as job_total, c.name as customer_name,
        COALESCE((SELECT SUM(r2.amount) FROM customer_receipts r2 WHERE r2.job_id = j.id AND r2.deleted_at IS NULL), 0) as total_paid_for_job
       FROM customer_receipts r
       JOIN job_orders j ON j.id = r.job_id
       JOIN customers c ON c.id = r.customer_id
       WHERE r.deleted_at IS NULL
       ORDER BY r.receipt_date DESC, r.id DESC`
    )
    .all()
    .map((r: any) => ({
      ...r,
      balance_due: Math.max(0, round2(r.job_total - r.total_paid_for_job)),
    }));
  res.json(rows);
});

coreRouter.post('/receipts', (req, res) => {
  const b = req.body || {};
  const db = getDb();

  const jobId = Number(b.job_id);
  const job = db.prepare('SELECT id, customer_id, total FROM job_orders WHERE id = ? AND deleted_at IS NULL').get(jobId) as any;
  if (!job) return res.status(400).json({ error: 'Please select a valid active job order.' });

  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Receipt amount must be greater than 0.' });
  }

  const rDate = parseToIsoDate(b.receipt_date || todayISO(), 'Receipt Date');
  if (rDate.error) return res.status(400).json({ error: rDate.error });

  const mode = VALID_PAY_MODES.has(b.mode) ? b.mode : 'UPI';
  const year = rDate.value.slice(0, 4);
  const receiptNo =
    typeof b.receipt_no === 'string' && b.receipt_no.trim()
      ? b.receipt_no.trim()
      : nextCode(`RCP-${year}-`, 'customer_receipts', 'receipt_no');
  const now = nowIST();

  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO customer_receipts (receipt_no, job_id, customer_id, amount, receipt_date, mode, reference_no, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        receiptNo,
        jobId,
        job.customer_id,
        round2(amount),
        rDate.value,
        mode,
        String(b.reference_no || '').trim(),
        String(b.notes || '').trim(),
        now,
        now
      );
    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id, receipt_no: receiptNo });
});

coreRouter.put('/receipts/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM customer_receipts WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Receipt not found.' });

  const b = req.body || {};
  const amount = b.amount !== undefined ? Number(b.amount) : existing.amount;
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Receipt amount must be greater than 0.' });
  }

  const rDate = parseToIsoDate(b.receipt_date ?? existing.receipt_date, 'Receipt Date');
  if (rDate.error) return res.status(400).json({ error: rDate.error });

  const mode = VALID_PAY_MODES.has(b.mode) ? b.mode : existing.mode;

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE customer_receipts SET amount = ?, receipt_date = ?, mode = ?, reference_no = ?, notes = ?, updated_at = ? WHERE id = ?`
    ).run(
      round2(amount),
      rDate.value,
      mode,
      b.reference_no !== undefined ? String(b.reference_no).trim() : existing.reference_no,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.delete('/receipts/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM customer_receipts WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Receipt not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE customer_receipts SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 4. VENDORS
// ============================================================
coreRouter.get('/vendors', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT v.*,
        COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.vendor_id = v.id AND p.deleted_at IS NULL), 0) as total_purchases,
        COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.vendor_id = v.id AND vp.deleted_at IS NULL), 0) as total_paid
       FROM vendors v
       WHERE v.deleted_at IS NULL
       ORDER BY v.id DESC`
    )
    .all()
    .map((v: any) => ({
      ...v,
      outstanding_payable: Math.max(0, round2(v.opening_payable + v.total_purchases - v.total_paid)),
    }));
  res.json(rows);
});

coreRouter.post('/vendors', (req, res) => {
  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Vendor name is required.' });

  const gstCheck = validateGSTIN(b.gstin);
  if (!gstCheck.valid) return res.status(400).json({ error: gstCheck.error });

  const openingPayable = b.opening_payable !== undefined && b.opening_payable !== '' ? Number(b.opening_payable) : 0;
  if (!Number.isFinite(openingPayable) || openingPayable < 0) {
    return res.status(400).json({ error: 'Opening payable must be 0 or greater.' });
  }

  const now = nowIST();
  const db = getDb();
  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO vendors (name, contact, phone, gstin, category, opening_payable, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        String(b.contact || '').trim(),
        String(b.phone || '').trim(),
        gstCheck.value,
        String(b.category || 'Paper').trim(),
        round2(openingPayable),
        String(b.notes || '').trim(),
        now,
        now
      );
    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id });
});

coreRouter.put('/vendors/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM vendors WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Vendor not found.' });

  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : existing.name;
  if (!name) return res.status(400).json({ error: 'Vendor name is required.' });

  const gstCheck = validateGSTIN(b.gstin !== undefined ? b.gstin : existing.gstin);
  if (!gstCheck.valid) return res.status(400).json({ error: gstCheck.error });

  const openingPayable = b.opening_payable !== undefined ? Number(b.opening_payable) : existing.opening_payable;
  if (!Number.isFinite(openingPayable) || openingPayable < 0) {
    return res.status(400).json({ error: 'Opening payable must be 0 or greater.' });
  }

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE vendors SET name = ?, contact = ?, phone = ?, gstin = ?, category = ?, opening_payable = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      name,
      b.contact !== undefined ? String(b.contact).trim() : existing.contact,
      b.phone !== undefined ? String(b.phone).trim() : existing.phone,
      gstCheck.value,
      b.category !== undefined ? String(b.category).trim() : existing.category,
      round2(openingPayable),
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.delete('/vendors/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM vendors WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Vendor not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE vendors SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 5. PURCHASES
// ============================================================
coreRouter.get('/purchases', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT p.*, v.name as vendor_name, v.gstin as vendor_gstin,
        COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.purchase_id = p.id AND vp.deleted_at IS NULL), 0) as paid_against_bill
       FROM purchases p
       JOIN vendors v ON v.id = p.vendor_id
       WHERE p.deleted_at IS NULL
       ORDER BY p.purchase_date DESC, p.id DESC`
    )
    .all();
  res.json(rows);
});

coreRouter.post('/purchases', (req, res) => {
  const b = req.body || {};
  const db = getDb();

  const vendorId = Number(b.vendor_id);
  const vendor = db.prepare('SELECT id FROM vendors WHERE id = ? AND deleted_at IS NULL').get(vendorId);
  if (!vendor) return res.status(400).json({ error: 'Please select a valid active vendor.' });

  const item = typeof b.item === 'string' ? b.item.trim() : '';
  if (!item) return res.status(400).json({ error: 'Purchased item name is required.' });

  const pDate = parseToIsoDate(b.purchase_date || todayISO(), 'Purchase Date');
  if (pDate.error) return res.status(400).json({ error: pDate.error });

  const qty = Number(b.quantity);
  const rate = Number(b.rate);
  const gstPct = b.gst_percent !== undefined && b.gst_percent !== '' ? Number(b.gst_percent) : 18;
  if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Quantity must be greater than 0.' });
  if (!Number.isFinite(rate) || rate < 0) return res.status(400).json({ error: 'Rate must be 0 or greater.' });
  if (!Number.isFinite(gstPct) || gstPct < 0 || gstPct > 28) {
    return res.status(400).json({ error: 'GST % must be between 0 and 28.' });
  }

  const amount = round2(qty * rate);
  const gstAmount = round2((amount * gstPct) / 100);
  const total = round2(amount + gstAmount);
  const paymentStatus = VALID_PURCHASE_STATUSES.has(b.payment_status) ? b.payment_status : 'Unpaid';
  const now = nowIST();

  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO purchases (purchase_date, vendor_id, item, category, quantity, rate, amount, gst_percent, gst_amount, total, bill_no, payment_status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        pDate.value,
        vendorId,
        item,
        String(b.category || 'Paper').trim(),
        qty,
        rate,
        amount,
        gstPct,
        gstAmount,
        total,
        String(b.bill_no || '').trim(),
        paymentStatus,
        String(b.notes || '').trim(),
        now,
        now
      );
    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id });
});

coreRouter.put('/purchases/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM purchases WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Purchase not found.' });

  const b = req.body || {};
  const vendorId = b.vendor_id !== undefined ? Number(b.vendor_id) : existing.vendor_id;
  const vendor = db.prepare('SELECT id FROM vendors WHERE id = ? AND deleted_at IS NULL').get(vendorId);
  if (!vendor) return res.status(400).json({ error: 'Please select a valid active vendor.' });

  const item = typeof b.item === 'string' ? b.item.trim() : existing.item;
  if (!item) return res.status(400).json({ error: 'Purchased item name is required.' });

  const pDate = parseToIsoDate(b.purchase_date ?? existing.purchase_date, 'Purchase Date');
  if (pDate.error) return res.status(400).json({ error: pDate.error });

  const qty = b.quantity !== undefined ? Number(b.quantity) : existing.quantity;
  const rate = b.rate !== undefined ? Number(b.rate) : existing.rate;
  const gstPct = b.gst_percent !== undefined ? Number(b.gst_percent) : existing.gst_percent;
  if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'Quantity must be greater than 0.' });
  if (!Number.isFinite(rate) || rate < 0) return res.status(400).json({ error: 'Rate must be 0 or greater.' });
  if (!Number.isFinite(gstPct) || gstPct < 0 || gstPct > 28) {
    return res.status(400).json({ error: 'GST % must be between 0 and 28.' });
  }

  const amount = round2(qty * rate);
  const gstAmount = round2((amount * gstPct) / 100);
  const total = round2(amount + gstAmount);
  const paymentStatus = VALID_PURCHASE_STATUSES.has(b.payment_status) ? b.payment_status : existing.payment_status;

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE purchases SET purchase_date = ?, vendor_id = ?, item = ?, category = ?, quantity = ?, rate = ?, amount = ?, gst_percent = ?, gst_amount = ?, total = ?, bill_no = ?, payment_status = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      pDate.value,
      vendorId,
      item,
      b.category !== undefined ? String(b.category).trim() : existing.category,
      qty,
      rate,
      amount,
      gstPct,
      gstAmount,
      total,
      b.bill_no !== undefined ? String(b.bill_no).trim() : existing.bill_no,
      paymentStatus,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.delete('/purchases/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM purchases WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Purchase not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE purchases SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 6. VENDOR PAYMENTS
// ============================================================
coreRouter.get('/vendor-payments', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT vp.*, v.name as vendor_name, p.bill_no as purchase_bill_no, p.item as purchase_item
       FROM vendor_payments vp
       JOIN vendors v ON v.id = vp.vendor_id
       LEFT JOIN purchases p ON p.id = vp.purchase_id
       WHERE vp.deleted_at IS NULL
       ORDER BY vp.payment_date DESC, vp.id DESC`
    )
    .all();
  res.json(rows);
});

coreRouter.post('/vendor-payments', (req, res) => {
  const b = req.body || {};
  const db = getDb();

  const vendorId = Number(b.vendor_id);
  const vendor = db.prepare('SELECT id FROM vendors WHERE id = ? AND deleted_at IS NULL').get(vendorId);
  if (!vendor) return res.status(400).json({ error: 'Please select a valid active vendor.' });

  const purchaseId = b.purchase_id ? Number(b.purchase_id) : null;
  if (purchaseId !== null) {
    const p = db.prepare('SELECT id FROM purchases WHERE id = ? AND vendor_id = ? AND deleted_at IS NULL').get(purchaseId, vendorId);
    if (!p) return res.status(400).json({ error: 'Selected bill does not belong to this vendor.' });
  }

  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than 0.' });
  }

  const pDate = parseToIsoDate(b.payment_date || todayISO(), 'Payment Date');
  if (pDate.error) return res.status(400).json({ error: pDate.error });

  const mode = VALID_PAY_MODES.has(b.mode) ? b.mode : 'Bank';
  const now = nowIST();

  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO vendor_payments (vendor_id, purchase_id, amount, payment_date, mode, reference_no, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        vendorId,
        purchaseId,
        round2(amount),
        pDate.value,
        mode,
        String(b.reference_no || '').trim(),
        String(b.notes || '').trim(),
        now,
        now
      );

    if (purchaseId !== null) {
      const p = db.prepare('SELECT total, payment_status FROM purchases WHERE id = ?').get(purchaseId) as any;
      const paidSum = (
        db
          .prepare('SELECT COALESCE(SUM(amount), 0) as s FROM vendor_payments WHERE purchase_id = ? AND deleted_at IS NULL')
          .get(purchaseId) as { s: number }
      ).s;
      if (p && paidSum >= p.total - 0.01 && p.payment_status !== 'Paid') {
        db.prepare("UPDATE purchases SET payment_status = 'Paid', updated_at = ? WHERE id = ?").run(now, purchaseId);
      }
    }

    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id });
});

coreRouter.put('/vendor-payments/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM vendor_payments WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Vendor payment not found.' });

  const b = req.body || {};
  const amount = b.amount !== undefined ? Number(b.amount) : existing.amount;
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than 0.' });
  }

  const pDate = parseToIsoDate(b.payment_date ?? existing.payment_date, 'Payment Date');
  if (pDate.error) return res.status(400).json({ error: pDate.error });

  const mode = VALID_PAY_MODES.has(b.mode) ? b.mode : existing.mode;

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE vendor_payments SET amount = ?, payment_date = ?, mode = ?, reference_no = ?, notes = ?, updated_at = ? WHERE id = ?`
    ).run(
      round2(amount),
      pDate.value,
      mode,
      b.reference_no !== undefined ? String(b.reference_no).trim() : existing.reference_no,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.delete('/vendor-payments/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM vendor_payments WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Vendor payment not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE vendor_payments SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 7. FOLLOW-UPS / TASKS
// ============================================================
coreRouter.get('/follow-ups', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT f.*, c.name as customer_name, j.job_no
       FROM follow_ups f
       LEFT JOIN customers c ON c.id = f.customer_id
       LEFT JOIN job_orders j ON j.id = f.job_id
       WHERE f.deleted_at IS NULL
       ORDER BY CASE WHEN f.status = 'Pending' THEN 0 ELSE 1 END, f.due_date ASC, f.id DESC`
    )
    .all();
  res.json(rows);
});

coreRouter.post('/follow-ups', (req, res) => {
  const b = req.body || {};
  const db = getDb();

  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (!title) return res.status(400).json({ error: 'Task / follow-up title is required.' });

  const dueDate = parseToIsoDate(b.due_date || todayISO(), 'Due Date');
  if (dueDate.error) return res.status(400).json({ error: dueDate.error });

  const customerId = b.customer_id ? Number(b.customer_id) : null;
  const jobId = b.job_id ? Number(b.job_id) : null;
  const status = VALID_FOLLOWUP_STATUSES.has(b.status) ? b.status : 'Pending';
  const now = nowIST();

  const id = withAuditActor(db, actorOf(req), () => {
    const info = db
      .prepare(
        `INSERT INTO follow_ups (customer_id, job_id, title, due_date, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(customerId, jobId, title, dueDate.value, status, String(b.notes || '').trim(), now, now);
    return Number(info.lastInsertRowid);
  });

  res.status(201).json({ id });
});

coreRouter.put('/follow-ups/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM follow_ups WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Follow-up not found.' });

  const b = req.body || {};
  const title = typeof b.title === 'string' ? b.title.trim() : existing.title;
  if (!title) return res.status(400).json({ error: 'Task / follow-up title is required.' });

  const dueDate = parseToIsoDate(b.due_date ?? existing.due_date, 'Due Date');
  if (dueDate.error) return res.status(400).json({ error: dueDate.error });

  const status = VALID_FOLLOWUP_STATUSES.has(b.status) ? b.status : existing.status;

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE follow_ups SET customer_id = ?, job_id = ?, title = ?, due_date = ?, status = ?, notes = ?, updated_at = ? WHERE id = ?`
    ).run(
      b.customer_id !== undefined ? (b.customer_id ? Number(b.customer_id) : null) : existing.customer_id,
      b.job_id !== undefined ? (b.job_id ? Number(b.job_id) : null) : existing.job_id,
      title,
      dueDate.value,
      status,
      b.notes !== undefined ? String(b.notes).trim() : existing.notes,
      nowIST(),
      id
    );
  });

  res.json({ ok: true });
});

coreRouter.patch('/follow-ups/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM follow_ups WHERE id = ? AND deleted_at IS NULL').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Follow-up not found.' });

  const nextStatus = existing.status === 'Done' ? 'Pending' : 'Done';
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE follow_ups SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, nowIST(), id);
  });
  res.json({ ok: true, status: nextStatus });
});

coreRouter.delete('/follow-ups/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM follow_ups WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) return res.status(404).json({ error: 'Follow-up not found.' });

  const now = nowIST();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE follow_ups SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?').run(
      now,
      actorOf(req).username,
      now,
      id
    );
  });
  res.json({ ok: true });
});

// ============================================================
// 8. CHANGE MONITORING: LIVE SSE, AUDIT LOG, RECORD HISTORY, TRASH/RESTORE
// ============================================================
coreRouter.get('/activity/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  registerSseClient(res);

  const timer = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(timer);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(timer);
  });
});

coreRouter.get('/audit-log', (req, res) => {
  const db = getDb();
  const clauses: string[] = [];
  const params: any[] = [];

  if (typeof req.query.fromDate === 'string' && req.query.fromDate.trim()) {
    const d = parseToIsoDate(req.query.fromDate, 'From Date');
    if (d.value) {
      clauses.push('substr(timestamp, 1, 10) >= ?');
      params.push(d.value);
    }
  }
  if (typeof req.query.toDate === 'string' && req.query.toDate.trim()) {
    const d = parseToIsoDate(req.query.toDate, 'To Date');
    if (d.value) {
      clauses.push('substr(timestamp, 1, 10) <= ?');
      params.push(d.value);
    }
  }
  if (typeof req.query.username === 'string' && req.query.username !== 'all' && req.query.username.trim()) {
    clauses.push('username = ?');
    params.push(req.query.username.trim());
  }
  if (typeof req.query.table_name === 'string' && req.query.table_name !== 'all' && req.query.table_name.trim()) {
    clauses.push('table_name = ?');
    params.push(req.query.table_name.trim());
  }
  if (typeof req.query.action === 'string' && req.query.action !== 'all' && req.query.action.trim()) {
    clauses.push('action = ?');
    params.push(req.query.action.trim());
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    const q = `%${req.query.search.trim()}%`;
    clauses.push('(summary LIKE ? OR field_name LIKE ? OR old_value LIKE ? OR new_value LIKE ? OR record_id LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const limit = Math.min(500, Math.max(20, Number(req.query.limit) || 200));
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM audit_log ${whereSql} ORDER BY id DESC LIMIT ?`)
    .all(...params, limit);

  const users = db.prepare('SELECT DISTINCT username FROM audit_log ORDER BY username ASC').all() as Array<{ username: string }>;
  res.json({ rows, users: users.map((u) => u.username) });
});

coreRouter.get('/history/:table/:id', (req, res) => {
  const { table, id } = req.params;
  if (!VALID_TABLES.has(table)) {
    return res.status(400).json({ error: 'Invalid module table.' });
  }
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM audit_log WHERE table_name = ? AND record_id = ? ORDER BY id DESC')
    .all(table, String(id));
  res.json(rows);
});

coreRouter.get('/trash', requireAdmin, (_req, res) => {
  const db = getDb();
  const items: Array<{ table_name: string; id: number; label: string; deleted_at: string; deleted_by: string | null }> = [];
  for (const spec of TRACKED_TABLES.filter((s) => s.hasSoftDelete !== false)) {
    const rows = db
      .prepare(
        `SELECT id, ${spec.labelField} as label, deleted_at, deleted_by FROM ${spec.table} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`
      )
      .all() as Array<{ id: number; label: string; deleted_at: string; deleted_by: string | null }>;
    for (const r of rows) {
      items.push({
        table_name: spec.table,
        id: r.id,
        label: String(r.label || `#${r.id}`),
        deleted_at: r.deleted_at,
        deleted_by: r.deleted_by,
      });
    }
  }
  items.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  res.json(items);
});

coreRouter.post('/trash/:table/:id/restore', requireAdmin, (req, res) => {
  const { table, id } = req.params;
  if (!VALID_TABLES.has(table)) {
    return res.status(400).json({ error: 'Invalid module table.' });
  }
  const numId = Number(id);
  const db = getDb();
  const existing = db.prepare(`SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NOT NULL`).get(numId);
  if (!existing) {
    return res.status(404).json({ error: 'Deleted record not found.' });
  }

  withAuditActor(db, actorOf(req), () => {
    db.prepare(`UPDATE ${table} SET deleted_at = NULL, deleted_by = NULL, updated_at = ? WHERE id = ?`).run(
      nowIST(),
      numId
    );
  });

  res.json({ ok: true });
});

// ============================================================
// 9. BUSINESS & INVOICE SETTINGS
// ============================================================
coreRouter.get('/settings', (_req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(row);
});

coreRouter.put('/settings', requireAdmin, (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM settings WHERE id = 1').get() as any;
  const b = req.body || {};

  const businessName =
    typeof b.business_name === 'string' ? b.business_name.trim() : existing.business_name;
  if (!businessName) {
    return res.status(400).json({ error: 'Legal Business Name is required.' });
  }

  const gstCheck = validateGSTIN(b.gstin !== undefined ? b.gstin : existing.gstin);
  if (!gstCheck.valid) return res.status(400).json({ error: gstCheck.error });

  const stateCodeRaw =
    b.state_code !== undefined ? String(b.state_code).trim() : String(existing.state_code || '27').trim();
  if (!isValidStateCode(stateCodeRaw)) {
    return res.status(400).json({
      error: 'State code must be a valid 2-digit Indian GST state code (e.g., 27 for Maharashtra).',
    });
  }

  const defaultHsnSac =
    b.default_hsn_sac !== undefined ? String(b.default_hsn_sac || '').trim().slice(0, 16) : existing.default_hsn_sac;

  withAuditActor(db, actorOf(req), () => {
    db.prepare(
      `UPDATE settings SET
        business_name = ?, trade_name = ?, gstin = ?, state_code = ?,
        address = ?, phone = ?, email = ?, default_hsn_sac = ?,
        bank_details = ?, invoice_terms = ?, updated_at = ?
       WHERE id = 1`
    ).run(
      businessName,
      b.trade_name !== undefined ? String(b.trade_name || '').trim() : existing.trade_name,
      gstCheck.value,
      stateCodeRaw,
      b.address !== undefined ? String(b.address || '').trim() : existing.address,
      b.phone !== undefined ? String(b.phone || '').trim() : existing.phone,
      b.email !== undefined ? String(b.email || '').trim() : existing.email,
      defaultHsnSac,
      b.bank_details !== undefined ? String(b.bank_details || '').trim() : existing.bank_details,
      b.invoice_terms !== undefined ? String(b.invoice_terms || '').trim() : existing.invoice_terms,
      nowIST()
    );
  });

  const updated = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(updated);
});

const MAX_LOGO_BYTES = 300 * 1024;

function parseAndValidateLogoDataUrl(raw: unknown): { dataUrl?: string; error?: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { error: 'Please select a PNG or JPG image file.' };
  }
  const m = raw.trim().match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) {
    return { error: 'Logo must be a valid PNG or JPG image.' };
  }
  const declaredType = m[1].toLowerCase() === 'png' ? 'png' : 'jpeg';
  const cleanB64 = m[2].replace(/\s+/g, '');
  const buf = Buffer.from(cleanB64, 'base64');

  if (buf.length === 0) {
    return { error: 'Logo image is empty.' };
  }
  if (buf.length > MAX_LOGO_BYTES) {
    return { error: 'Logo image must be 300 KB or smaller.' };
  }

  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

  if (declaredType === 'png' && !isPng) {
    return { error: 'File content does not match a valid PNG image header.' };
  }
  if (declaredType === 'jpeg' && !isJpeg) {
    return { error: 'File content does not match a valid JPG/JPEG image header.' };
  }

  return { dataUrl: `data:image/${declaredType};base64,${buf.toString('base64')}` };
}

coreRouter.put('/settings/logo', requireAdmin, (req, res) => {
  const parsed = parseAndValidateLogoDataUrl(req.body?.logo_data_url);
  if (parsed.error || !parsed.dataUrl) {
    return res.status(400).json({ error: parsed.error || 'Invalid logo image.' });
  }

  const validatedLogo = parsed.dataUrl;
  const db = getDb();
  withAuditActor(db, actorOf(req), () => {
    db.prepare('UPDATE settings SET logo_data_url = ?, updated_at = ? WHERE id = 1').run(
      validatedLogo,
      nowIST()
    );
  });

  const updated = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(updated);
});

coreRouter.delete('/settings/logo', requireAdmin, (req, res) => {
  const db = getDb();
  withAuditActor(db, actorOf(req), () => {
    db.prepare("UPDATE settings SET logo_data_url = '', updated_at = ? WHERE id = 1").run(nowIST());
  });

  const updated = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(updated);
});
