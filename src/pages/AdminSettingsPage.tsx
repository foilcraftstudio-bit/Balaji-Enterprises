import { useEffect, useRef, useState } from 'react';
import { BellRing, Building2, Database, Download, Image as ImageIcon, Plus, Save, Shield, Trash2, Upload, UserCheck } from 'lucide-react';
import { ConfirmDialog, useConfirmDialog } from '../components/ConfirmDialog.tsx';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import type { BusinessSettings } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { INDIAN_STATES } from '../utils/format.ts';
import { DEFAULT_VENDOR_ALERT_SETTINGS } from '../utils/vendorAlerts.ts';

interface BackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

interface CrmUser {
  id: number;
  username: string;
  full_name: string;
  role: 'Admin' | 'Staff';
  is_active: number;
  created_at: string;
}

export function AdminSettingsPage() {
  const [backupsDir, setBackupsDir] = useState('./backups');
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [users, setUsers] = useState<CrmUser[]>([]);
  const [settingsForm, setSettingsForm] = useState({
    business_name: 'Balaji Enterprises',
    trade_name: '',
    gstin: '',
    state_code: '27',
    address: '',
    phone: '',
    email: '',
    default_hsn_sac: '',
    bank_details: '',
    invoice_terms: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [alertForm, setAlertForm] = useState({
    gst_bill_due_soon_days: String(DEFAULT_VENDOR_ALERT_SETTINGS.gst_bill_due_soon_days),
    gst_bill_overdue_days: String(DEFAULT_VENDOR_ALERT_SETTINGS.gst_bill_overdue_days),
    non_gst_bill_due_soon_days: String(DEFAULT_VENDOR_ALERT_SETTINGS.non_gst_bill_due_soon_days),
    non_gst_bill_overdue_days: String(DEFAULT_VENDOR_ALERT_SETTINGS.non_gst_bill_overdue_days),
    gst_credit_risk_days: String(DEFAULT_VENDOR_ALERT_SETTINGS.gst_credit_risk_days),
  });
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [alertErr, setAlertErr] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false);
  const [savingLogo, setSavingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const { showSuccess, showError } = useToast();
  const { confirmProps, requestConfirm } = useConfirmDialog();

  const [newUser, setNewUser] = useState({
    username: '',
    full_name: '',
    password: '',
    role: 'Staff' as 'Admin' | 'Staff',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [s, b, u] = await Promise.all([
        apiFetch<BusinessSettings>('/api/settings'),
        apiFetch<{ backupsDir: string; files: BackupFile[] }>('/api/backups'),
        apiFetch<CrmUser[]>('/api/users'),
      ]);
      if (s) {
        setSettingsForm({
          business_name: s.business_name || 'Balaji Enterprises',
          trade_name: s.trade_name || '',
          gstin: s.gstin || '',
          state_code: s.state_code || '27',
          address: s.address || '',
          phone: s.phone || '',
          email: s.email || '',
          default_hsn_sac: s.default_hsn_sac || '',
          bank_details: s.bank_details || '',
          invoice_terms: s.invoice_terms || '',
        });
        setAlertForm({
          gst_bill_due_soon_days: String(
            s.gst_bill_due_soon_days ?? DEFAULT_VENDOR_ALERT_SETTINGS.gst_bill_due_soon_days
          ),
          gst_bill_overdue_days: String(
            s.gst_bill_overdue_days ?? DEFAULT_VENDOR_ALERT_SETTINGS.gst_bill_overdue_days
          ),
          non_gst_bill_due_soon_days: String(
            s.non_gst_bill_due_soon_days ?? DEFAULT_VENDOR_ALERT_SETTINGS.non_gst_bill_due_soon_days
          ),
          non_gst_bill_overdue_days: String(
            s.non_gst_bill_overdue_days ?? DEFAULT_VENDOR_ALERT_SETTINGS.non_gst_bill_overdue_days
          ),
          gst_credit_risk_days: String(
            s.gst_credit_risk_days ?? DEFAULT_VENDOR_ALERT_SETTINGS.gst_credit_risk_days
          ),
        });
        setLogoDataUrl(s.logo_data_url || '');
        setLogoPreviewFailed(false);
      }
      setBackupsDir(b.backupsDir);
      setFiles(b.files);
      setUsers(u);
    } catch (e: any) {
      showError(`Failed to load settings: ${e?.message || 'Error'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setErr('');
    setMsg('');
    try {
      const updated = await apiFetch<BusinessSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setSettingsForm({
        business_name: updated.business_name || 'Balaji Enterprises',
        trade_name: updated.trade_name || '',
        gstin: updated.gstin || '',
        state_code: updated.state_code || '27',
        address: updated.address || '',
        phone: updated.phone || '',
        email: updated.email || '',
        default_hsn_sac: updated.default_hsn_sac || '',
        bank_details: updated.bank_details || '',
        invoice_terms: updated.invoice_terms || '',
      });
      setMsg('Business & Invoice settings saved and recorded in the Audit Log.');
      showSuccess('Business & Invoice settings saved');
    } catch (e: any) {
      setErr(e.message);
      showError(`Failed to save settings: ${e.message}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const parseWholeDaysInput = (raw: string, label: string): { value?: number; error?: string } => {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return { error: `${label} must be a whole number of at least 1.` };
    }
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 1) {
      return { error: `${label} must be a whole number of at least 1.` };
    }
    return { value: n };
  };

  const handleSaveAlertSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertErr('');
    setErr('');
    setMsg('');

    const gstDueSoon = parseWholeDaysInput(alertForm.gst_bill_due_soon_days, 'GST bill due-soon days');
    if (gstDueSoon.error || gstDueSoon.value === undefined) {
      setAlertErr(gstDueSoon.error!);
      showError(gstDueSoon.error!);
      return;
    }
    const gstOverdue = parseWholeDaysInput(alertForm.gst_bill_overdue_days, 'GST bill overdue days');
    if (gstOverdue.error || gstOverdue.value === undefined) {
      setAlertErr(gstOverdue.error!);
      showError(gstOverdue.error!);
      return;
    }
    const nonGstDueSoon = parseWholeDaysInput(
      alertForm.non_gst_bill_due_soon_days,
      'Non-GST bill due-soon days'
    );
    if (nonGstDueSoon.error || nonGstDueSoon.value === undefined) {
      setAlertErr(nonGstDueSoon.error!);
      showError(nonGstDueSoon.error!);
      return;
    }
    const nonGstOverdue = parseWholeDaysInput(
      alertForm.non_gst_bill_overdue_days,
      'Non-GST bill overdue days'
    );
    if (nonGstOverdue.error || nonGstOverdue.value === undefined) {
      setAlertErr(nonGstOverdue.error!);
      showError(nonGstOverdue.error!);
      return;
    }
    const gstCreditRisk = parseWholeDaysInput(
      alertForm.gst_credit_risk_days,
      'GST credit at risk days'
    );
    if (gstCreditRisk.error || gstCreditRisk.value === undefined) {
      setAlertErr(gstCreditRisk.error!);
      showError(gstCreditRisk.error!);
      return;
    }

    if (gstDueSoon.value >= gstOverdue.value) {
      const m = 'GST bill due-soon days must be smaller than GST bill overdue days.';
      setAlertErr(m);
      showError(m);
      return;
    }
    if (nonGstDueSoon.value >= nonGstOverdue.value) {
      const m = 'Non-GST bill due-soon days must be smaller than non-GST bill overdue days.';
      setAlertErr(m);
      showError(m);
      return;
    }
    if (gstCreditRisk.value > 179) {
      const m = 'GST credit at risk days must be no more than 179 days.';
      setAlertErr(m);
      showError(m);
      return;
    }

    setSavingAlerts(true);
    try {
      const updated = await apiFetch<BusinessSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          gst_bill_due_soon_days: gstDueSoon.value,
          gst_bill_overdue_days: gstOverdue.value,
          non_gst_bill_due_soon_days: nonGstDueSoon.value,
          non_gst_bill_overdue_days: nonGstOverdue.value,
          gst_credit_risk_days: gstCreditRisk.value,
        }),
      });
      setAlertForm({
        gst_bill_due_soon_days: String(updated.gst_bill_due_soon_days ?? gstDueSoon.value),
        gst_bill_overdue_days: String(updated.gst_bill_overdue_days ?? gstOverdue.value),
        non_gst_bill_due_soon_days: String(updated.non_gst_bill_due_soon_days ?? nonGstDueSoon.value),
        non_gst_bill_overdue_days: String(updated.non_gst_bill_overdue_days ?? nonGstOverdue.value),
        gst_credit_risk_days: String(updated.gst_credit_risk_days ?? gstCreditRisk.value),
      });
      setMsg('Vendor payment alert day rules saved and recorded in the Audit Log.');
      showSuccess('Vendor payment alert rules saved');
    } catch (saveErr: any) {
      const m = saveErr?.message || 'Failed to save alert rules';
      setAlertErr(m);
      showError(`Failed to save alert rules: ${m}`);
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validMime = file.type === 'image/png' || file.type === 'image/jpeg';
    const validExt = /\.(png|jpe?g)$/i.test(file.name);
    if (!validMime && !validExt) {
      const m = 'Logo must be a PNG or JPG image.';
      setErr(m);
      showError(m);
      return;
    }
    if (file.size > 300 * 1024) {
      const m = 'Logo image must be 300 KB or smaller.';
      setErr(m);
      showError(m);
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        showError('Failed to read selected image file.');
        return;
      }
      setSavingLogo(true);
      setErr('');
      setMsg('');
      try {
        const updated = await apiFetch<BusinessSettings>('/api/settings/logo', {
          method: 'PUT',
          body: JSON.stringify({ logo_data_url: result }),
        });
        setLogoDataUrl(updated.logo_data_url || result);
        setLogoPreviewFailed(false);
        setMsg('Business logo updated and recorded in the Audit Log.');
        showSuccess('Logo updated');
      } catch (uploadErr: any) {
        const m = uploadErr?.message || 'Failed to upload logo';
        setErr(m);
        showError(`Failed to upload logo: ${m}`);
      } finally {
        setSavingLogo(false);
      }
    };
    reader.onerror = () => {
      showError('Failed to read image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    requestConfirm({
      title: 'Remove Business Logo?',
      message: 'Are you sure you want to remove the business logo from printed GST Invoices and Job Tickets?',
      confirmLabel: 'Remove Logo',
      tone: 'danger',
      onConfirm: async () => {
        setSavingLogo(true);
        setErr('');
        setMsg('');
        try {
          await apiFetch<BusinessSettings>('/api/settings/logo', { method: 'DELETE' });
          setLogoDataUrl('');
          setLogoPreviewFailed(false);
          setMsg('Business logo removed and recorded in the Audit Log.');
          showSuccess('Logo removed');
        } catch (delErr: any) {
          const m = delErr?.message || 'Failed to remove logo';
          setErr(m);
          showError(`Failed to remove logo: ${m}`);
        } finally {
          setSavingLogo(false);
        }
      },
    });
  };

  const handleBackupNow = async () => {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ filename: string; files: BackupFile[] }>('/api/backups/run', { method: 'POST' });
      setFiles(res.files);
      setMsg(`Created backup: ${res.filename} (keeping latest 30 daily backups).`);
      showSuccess(`Backup created: ${res.filename}`);
    } catch (e: any) {
      setErr(e.message);
      showError(`Backup failed: ${e.message}`);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      setNewUser({ username: '', full_name: '', password: '', role: 'Staff' });
      setMsg('New user created.');
      showSuccess('User created');
      await load();
    } catch (e: any) {
      setErr(e.message);
      showError(`Failed to create user: ${e.message}`);
    }
  };

  const toggleActive = async (u: CrmUser) => {
    setErr('');
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: u.is_active ? 0 : 1 }),
      });
      showSuccess(`User ${u.username} ${u.is_active ? 'disabled' : 'enabled'}`);
      await load();
    } catch (e: any) {
      setErr(e.message);
      showError(`Failed to update user: ${e.message}`);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 max-w-4xl">
        <TableSkeleton rows={5} cols={2} />
        <TableSkeleton rows={4} cols={3} />
      </div>
    );
  }

  const inputCls =
    'w-full px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg';
  const labelCls = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="space-y-6 max-w-4xl">
      {msg && <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-200">{msg}</div>}
      {err && <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-200">{err}</div>}

      {/* Business & GST Invoice Settings */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-5 h-5 text-indigo-700 dark:text-indigo-400 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Business &amp; GST Invoice Settings</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Used on printed GST Invoices and Authorised Signatory line. Every edit is automatically audit-logged.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>
                Legal Business Name (GST Certificate) *
              </label>
              <input
                required
                value={settingsForm.business_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, business_name: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>
                Trade Name (optional — printed smaller under Legal Name)
              </label>
              <input
                value={settingsForm.trade_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, trade_name: e.target.value })}
                placeholder="e.g., Murugan Enterprise"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>
                Business GSTIN (15 characters)
              </label>
              <input
                value={settingsForm.gstin}
                onChange={(e) => setSettingsForm({ ...settingsForm, gstin: e.target.value.toUpperCase() })}
                placeholder="e.g., 27AABCU9603R1ZM"
                className={`${inputCls} font-mono`}
              />
            </div>
            <div>
              <label className={labelCls}>
                Home State (for CGST+SGST vs IGST) *
              </label>
              <select
                value={settingsForm.state_code}
                onChange={(e) => setSettingsForm({ ...settingsForm, state_code: e.target.value })}
                className={inputCls}
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} - {st.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input
                value={settingsForm.phone}
                onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                placeholder="e.g., +91 98200 XXXXX"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input
                type="email"
                value={settingsForm.email}
                onChange={(e) => setSettingsForm({ ...settingsForm, email: e.target.value })}
                placeholder="e.g., accounts@example.com"
                className={inputCls}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Business Address</label>
              <textarea
                rows={2}
                value={settingsForm.address}
                onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                placeholder="Shop / Workshop address, Mumbai, Maharashtra PIN"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>
                Default HSN / SAC Code
              </label>
              <input
                maxLength={16}
                value={settingsForm.default_hsn_sac}
                onChange={(e) => setSettingsForm({ ...settingsForm, default_hsn_sac: e.target.value })}
                placeholder="Enter default HSN / SAC"
                className={`${inputCls} font-mono`}
              />
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Confirm HSN/SAC code and GST rate with your CA.
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Bank Details (printed on invoice)</label>
              <textarea
                rows={2}
                value={settingsForm.bank_details}
                onChange={(e) => setSettingsForm({ ...settingsForm, bank_details: e.target.value })}
                placeholder="Bank Name, Account No., IFSC Code, Branch"
                className={inputCls}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Invoice Terms &amp; Conditions</label>
              <textarea
                rows={2}
                value={settingsForm.invoice_terms}
                onChange={(e) => setSettingsForm({ ...settingsForm, invoice_terms: e.target.value })}
                placeholder="1. Goods once printed cannot be returned.&#10;2. Subject to Mumbai jurisdiction."
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Business Logo for GST Invoice &amp; Job Ticket (PNG or JPG, max 300 KB)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Stored inside the database so it is included in daily backups. Printed at max 25 mm height beside the business name.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="w-40 h-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center p-1.5 overflow-hidden">
                  {logoDataUrl && !logoPreviewFailed ? (
                    <img
                      src={logoDataUrl}
                      alt="Business logo preview"
                      onError={() => setLogoPreviewFailed(true)}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <ImageIcon className="w-4 h-4" />
                      <span>No logo uploaded</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                    onChange={handleLogoFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={savingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {savingLogo ? 'Uploading...' : logoDataUrl ? 'Replace Logo' : 'Upload Logo'}
                  </button>

                  {logoDataUrl && (
                    <button
                      type="button"
                      disabled={savingLogo}
                      onClick={handleRemoveLogo}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove Logo
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-700">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {savingSettings ? 'Saving...' : 'Save Business & Invoice Settings'}
            </button>
          </div>
        </form>
      </div>

      {/* Vendor Payment Alert Day Rules */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <BellRing className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Vendor Payment Alert Rules (Days from Bill Date)</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Controls amber &ldquo;Due soon&rdquo;, red &ldquo;Overdue&rdquo;, and 180-day GST credit warning badges on unpaid or part-paid vendor bills. Saved independently from business details and logo.
            </p>
          </div>
        </div>

        {alertErr && (
          <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-200">
            {alertErr}
          </div>
        )}

        <form noValidate onSubmit={handleSaveAlertSettings} className="space-y-3 text-sm">
          {[
            {
              key: 'gst_bill_due_soon_days' as const,
              label: 'GST Bill Due Soon (days)',
              ruleText: 'GST bills (GST > ₹0) turn amber ("Due soon") after this many days.',
            },
            {
              key: 'gst_bill_overdue_days' as const,
              label: 'GST Bill Overdue (days)',
              ruleText: 'GST bills (GST > ₹0) turn red ("Overdue") after this many days. Must be larger than GST due-soon days.',
            },
            {
              key: 'non_gst_bill_due_soon_days' as const,
              label: 'Non-GST Bill Due Soon (days)',
              ruleText: 'Non-GST bills (GST = ₹0) turn amber ("Due soon") after this many days.',
            },
            {
              key: 'non_gst_bill_overdue_days' as const,
              label: 'Non-GST Bill Overdue (days)',
              ruleText: 'Non-GST bills (GST = ₹0) turn red ("Overdue") after this many days. Must be larger than non-GST due-soon days.',
            },
            {
              key: 'gst_credit_risk_days' as const,
              label: 'GST Credit at Risk (days)',
              ruleText: 'Unpaid GST bills at or above this many days (max 179) show the red "GST credit at risk (180-day rule)" badge.',
            },
          ].map((item) => (
            <div
              key={item.key}
              className="grid grid-cols-1 sm:grid-cols-[200px_110px_1fr] gap-2 sm:gap-3 items-center p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40"
            >
              <label htmlFor={`alert-${item.key}`} className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {item.label}
              </label>
              <input
                id={`alert-${item.key}`}
                type="number"
                min={1}
                step={1}
                value={alertForm[item.key]}
                onChange={(e) => setAlertForm({ ...alertForm, [item.key]: e.target.value })}
                className={`${inputCls} font-mono text-right`}
              />
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                {item.ruleText}
              </p>
            </div>
          ))}

          <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-700">
            <button
              type="submit"
              disabled={savingAlerts}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {savingAlerts ? 'Saving...' : 'Save Vendor Alert Rules'}
            </button>
          </div>
        </form>
      </div>

      {/* Backups */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Database className="w-5 h-5 text-indigo-700 dark:text-indigo-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Automatic Daily Backups (Last 30 Retained)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                SQLite snapshots of <code>./data/crm.db</code> are saved daily to <code className="font-mono">{backupsDir}</code>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleBackupNow}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800"
          >
            Backup Now
          </button>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-3 py-2">Backup File</th>
                  <th className="px-3 py-2 text-right">Size</th>
                  <th className="px-3 py-2 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {files.map((f) => (
                  <tr key={f.filename}>
                    <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200">{f.filename}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500 dark:text-slate-400">
                      {(f.sizeBytes / 1024).toFixed(1)} KB
                    </td>
                    <td className="px-3 py-2 text-right">
                      <a
                        href={`/api/backups/download/${encodeURIComponent(f.filename)}`}
                        className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 hover:underline font-medium"
                      >
                        <Download className="w-3.5 h-3.5" /> Download
                      </a>
                    </td>
                  </tr>
                ))}
                {files.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-3 py-4 text-center text-slate-500 dark:text-slate-400">No backup files yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Users & Roles */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-indigo-700 dark:text-indigo-400" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">User Accounts &amp; Roles (bcrypt hashed)</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Admin has full access (delete, restore, export, import, backups, settings). Staff can enter and edit records.</p>
          </div>
        </div>

        <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
          <input required placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
          <input required placeholder="Full name" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
          <input required type="password" minLength={6} placeholder="Password (min 6)" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
          <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as any })} className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800">
            <option value="Staff">Staff</option>
            <option value="Admin">Admin</option>
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-indigo-700 text-white rounded-lg font-medium hover:bg-indigo-800">
            <Plus className="w-3.5 h-3.5" /> Add User
          </button>
        </form>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                <tr>
                  <th className="px-3 py-2">Username</th>
                  <th className="px-3 py-2">Full Name</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-2 font-mono font-semibold">{u.username}</td>
                    <td className="px-3 py-2">{u.full_name}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${u.role === 'Admin' ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'}`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-3 py-2">{u.is_active ? 'Active' : 'Disabled'}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => toggleActive(u)} className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 hover:underline">
                        <UserCheck className="w-3.5 h-3.5" /> {u.is_active ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ConfirmDialog {...confirmProps} />
    </div>
  );
}
