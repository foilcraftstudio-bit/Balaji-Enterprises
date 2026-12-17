import { useEffect, useState } from 'react';
import { Building2, Database, Download, Plus, Save, Shield, UserCheck } from 'lucide-react';
import type { BusinessSettings } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { INDIAN_STATES } from '../utils/format.ts';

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
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [newUser, setNewUser] = useState({
    username: '',
    full_name: '',
    password: '',
    role: 'Staff' as 'Admin' | 'Staff',
  });

  const load = () =>
    Promise.all([
      apiFetch<BusinessSettings>('/api/settings'),
      apiFetch<{ backupsDir: string; files: BackupFile[] }>('/api/backups'),
      apiFetch<CrmUser[]>('/api/users'),
    ]).then(([s, b, u]) => {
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
      }
      setBackupsDir(b.backupsDir);
      setFiles(b.files);
      setUsers(u);
    });

  useEffect(() => {
    void load();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setMsg('Business & Invoice settings saved and recorded in the Audit Log.');
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleBackupNow = async () => {
    setErr('');
    setMsg('');
    const res = await apiFetch<{ filename: string; files: BackupFile[] }>('/api/backups/run', { method: 'POST' });
    setFiles(res.files);
    setMsg(`Created backup: ${res.filename} (keeping latest 30 daily backups).`);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      setNewUser({ username: '', full_name: '', password: '', role: 'Staff' });
      setMsg('New user created.');
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const toggleActive = async (u: CrmUser) => {
    setErr('');
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: u.is_active ? 0 : 1 }),
      });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {msg && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{msg}</div>}
      {err && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">{err}</div>}

      {/* Business & GST Invoice Settings */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-5 h-5 text-indigo-700 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Business &amp; GST Invoice Settings</h3>
            <p className="text-xs text-slate-500">
              Used on printed GST Invoices and Authorised Signatory line. Every edit is automatically audit-logged.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Legal Business Name (GST Certificate) *
              </label>
              <input
                required
                value={settingsForm.business_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, business_name: e.target.value })}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Trade Name (optional — printed smaller under Legal Name)
              </label>
              <input
                value={settingsForm.trade_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, trade_name: e.target.value })}
                placeholder="e.g., Murugan Enterprise"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business GSTIN (15 characters)
              </label>
              <input
                value={settingsForm.gstin}
                onChange={(e) => setSettingsForm({ ...settingsForm, gstin: e.target.value.toUpperCase() })}
                placeholder="e.g., 27AABCU9603R1ZM"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Home State (for CGST+SGST vs IGST) *
              </label>
              <select
                value={settingsForm.state_code}
                onChange={(e) => setSettingsForm({ ...settingsForm, state_code: e.target.value })}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} - {st.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                value={settingsForm.phone}
                onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                placeholder="e.g., +91 98200 XXXXX"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={settingsForm.email}
                onChange={(e) => setSettingsForm({ ...settingsForm, email: e.target.value })}
                placeholder="e.g., accounts@example.com"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Business Address</label>
              <textarea
                rows={2}
                value={settingsForm.address}
                onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                placeholder="Shop / Workshop address, Mumbai, Maharashtra PIN"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default HSN / SAC Code
              </label>
              <input
                maxLength={16}
                value={settingsForm.default_hsn_sac}
                onChange={(e) => setSettingsForm({ ...settingsForm, default_hsn_sac: e.target.value })}
                placeholder="Enter default HSN / SAC"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
              <div className="text-[11px] text-slate-500 mt-1">
                Confirm HSN/SAC code and GST rate with your CA.
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Bank Details (printed on invoice)</label>
              <textarea
                rows={2}
                value={settingsForm.bank_details}
                onChange={(e) => setSettingsForm({ ...settingsForm, bank_details: e.target.value })}
                placeholder="Bank Name, Account No., IFSC Code, Branch"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Terms &amp; Conditions</label>
              <textarea
                rows={2}
                value={settingsForm.invoice_terms}
                onChange={(e) => setSettingsForm({ ...settingsForm, invoice_terms: e.target.value })}
                placeholder="1. Goods once printed cannot be returned.&#10;2. Subject to Mumbai jurisdiction."
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-200">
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

      {/* Backups */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Database className="w-5 h-5 text-indigo-700" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Automatic Daily Backups (Last 30 Retained)</h3>
              <p className="text-xs text-slate-500">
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

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="px-3 py-2">Backup File</th>
                <th className="px-3 py-2 text-right">Size</th>
                <th className="px-3 py-2 text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {files.map((f) => (
                <tr key={f.filename}>
                  <td className="px-3 py-2 font-mono text-slate-800">{f.filename}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-500">
                    {(f.sizeBytes / 1024).toFixed(1)} KB
                  </td>
                  <td className="px-3 py-2 text-right">
                    <a
                      href={`/api/backups/download/${encodeURIComponent(f.filename)}`}
                      className="inline-flex items-center gap-1 text-indigo-700 hover:underline font-medium"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                  </td>
                </tr>
              ))}
              {files.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-4 text-center text-slate-500">No backup files yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Users & Roles */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-indigo-700" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">User Accounts &amp; Roles (bcrypt hashed)</h3>
            <p className="text-xs text-slate-500">Admin has full access (delete, restore, export, import, backups, settings). Staff can enter and edit records.</p>
          </div>
        </div>

        <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
          <input required placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} className="px-2.5 py-1.5 border border-slate-300 rounded-lg" />
          <input required placeholder="Full name" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} className="px-2.5 py-1.5 border border-slate-300 rounded-lg" />
          <input required type="password" minLength={6} placeholder="Password (min 6)" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className="px-2.5 py-1.5 border border-slate-300 rounded-lg" />
          <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as any })} className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white">
            <option value="Staff">Staff</option>
            <option value="Admin">Admin</option>
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-indigo-700 text-white rounded-lg font-medium hover:bg-indigo-800">
            <Plus className="w-3.5 h-3.5" /> Add User
          </button>
        </form>

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                <th className="px-3 py-2">Username</th>
                <th className="px-3 py-2">Full Name</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2 font-mono font-semibold">{u.username}</td>
                  <td className="px-3 py-2">{u.full_name}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${u.role === 'Admin' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-800'}`}>
                      {u.role}
                    </span>
                  </td>
                  <td className="px-3 py-2">{u.is_active ? 'Active' : 'Disabled'}</td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => toggleActive(u)} className="inline-flex items-center gap-1 text-indigo-700 hover:underline">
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
  );
}
