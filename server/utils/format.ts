export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function todayISO(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function nowIST(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

export function validateGSTIN(raw: unknown): { valid: boolean; value: string; error?: string } {
  const cleaned = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!cleaned) return { valid: true, value: '' };
  if (!GSTIN_REGEX.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      error: 'GSTIN must be 15 characters in valid Indian format (e.g., 27AABCU9603R1ZM).',
    };
  }
  return { valid: true, value: cleaned };
}

export function parseToIsoDate(raw: unknown, label = 'Date'): { value: string; error?: string } {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return { value: raw.toISOString().slice(0, 10) };
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    return { value: '', error: `${label} is required.` };
  }
  const s = raw.trim();

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s) {
      return { value: s };
    }
    return { value: '', error: `${label} is not a valid calendar date.` };
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    const d = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso) {
      return { value: iso };
    }
    return { value: '', error: `${label} is not a valid calendar date.` };
  }

  return { value: '', error: `${label} must be in DD-MM-YYYY or YYYY-MM-DD format.` };
}

export function formatDDMMYYYY(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
}
