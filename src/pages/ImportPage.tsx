import { useEffect, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, RefreshCw, UploadCloud } from 'lucide-react';
import { TableSkeleton } from '../components/Skeleton.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../utils/api.ts';
import { formatDDMMYYYY, formatINR } from '../utils/format.ts';

interface InspectResponse {
  importDir: string;
  files: string[];
  selectedFile: string | null;
  sheets: Array<{ name: string; rowCount: number; headers: string[] }>;
  headers: string[];
  proposedMapping: Record<string, string>;
  targetFields: Array<{ key: string; label: string }>;
  sampleRows: Array<Record<string, string> & { __sheet: string }>;
}

interface PreviewResponse {
  validRows: any[];
  duplicateRows: any[];
  errorRows: Array<{ sheet: string; rowNum: number; error: string }>;
  newCustomers: string[];
}

export function ImportPage() {
  const [inspect, setInspect] = useState<InspectResponse | null>(null);
  const [selectedFile, setSelectedFile] = useState('');
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [resultMsg, setResultMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const { showSuccess, showError } = useToast();

  const loadInspect = (file?: string) => {
    setLoading(true);
    setError('');
    setPreview(null);
    const qs = file ? `?file=${encodeURIComponent(file)}` : '';
    apiFetch<InspectResponse>(`/api/import/inspect${qs}`)
      .then((res) => {
        setInspect(res);
        setSelectedFile(res.selectedFile || '');
        setSelectedSheets(res.sheets.map((s) => s.name));
        setMapping(res.proposedMapping || {});
      })
      .catch((err) => {
        setError(err.message);
        showError(`Failed to inspect import folder: ${err.message}`);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadInspect();
  }, []);

  const toggleSheet = (name: string) => {
    setPreview(null);
    setSelectedSheets((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]
    );
  };

  const handlePreview = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setError('');
    setResultMsg('');
    try {
      const res = await apiFetch<PreviewResponse>('/api/import/preview', {
        method: 'POST',
        body: JSON.stringify({ filename: selectedFile, sheets: selectedSheets, mapping }),
      });
      setPreview(res);
    } catch (err: any) {
      setError(err.message);
      showError(`Preview failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!selectedFile || !preview || preview.validRows.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<any>('/api/import/commit', {
        method: 'POST',
        body: JSON.stringify({ filename: selectedFile, sheets: selectedSheets, mapping }),
      });
      const summary = `Import complete: ${res.importedJobs} jobs imported, ${res.createdCustomers} new customers added, ${res.skippedDuplicates} duplicates skipped. Logged as 1 entry in Audit Log.`;
      setResultMsg(summary);
      showSuccess(`Imported ${res.importedJobs} job(s)`);
      setPreview(null);
    } catch (err: any) {
      setError(err.message);
      showError(`Import failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <FileSpreadsheet className="w-6 h-6 text-indigo-700 dark:text-indigo-400 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Excel Master Workbook Import</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Place your <code>.xlsx</code> workbook (monthly sheets Jan 2025 – Oct 2026) in{' '}
              <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 rounded">{inspect?.importDir || './import/'}</code>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => loadInspect(selectedFile)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Rescan ./import/
        </button>
      </div>

      {error && <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 rounded-lg">{error}</div>}
      {resultMsg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {resultMsg}
        </div>
      )}

      {loading ? (
        <TableSkeleton rows={4} cols={3} />
      ) : inspect && inspect.files.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-600 dark:text-slate-300">
          No <code>.xlsx</code> files found in <code className="font-mono">{inspect.importDir}</code> yet.
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Copy your workbook into that folder and click <strong>Rescan ./import/</strong>.
          </div>
        </div>
      ) : inspect ? (
        <>
          {/* Step 1: Select file, sheets & approve column mapping */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Step 1: Inspect &amp; Approve Column Mapping</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">Confirm which monthly sheets and Excel columns map to CRM job fields.</p>
              </div>
              <select
                value={selectedFile}
                onChange={(e) => loadInspect(e.target.value)}
                className="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
              >
                {inspect.files.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Sheets Found ({inspect.sheets.length}):</div>
              <div className="flex flex-wrap gap-2">
                {inspect.sheets.map((s) => (
                  <label key={s.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer bg-slate-50 dark:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={selectedSheets.includes(s.name)}
                      onChange={() => toggleSheet(s.name)}
                    />
                    <span className="font-medium">{s.name}</span>
                    <span className="text-slate-400">({s.rowCount})</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Column-to-Field Mapping:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {inspect.headers.map((h) => (
                  <div key={h} className="p-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate" title={h}>{h}</span>
                    <select
                      value={mapping[h] || ''}
                      onChange={(e) => {
                        setPreview(null);
                        setMapping({ ...mapping, [h]: e.target.value });
                      }}
                      className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="">-- Skip --</option>
                      {inspect.targetFields.map((tf) => (
                        <option key={tf.key} value={tf.key}>{tf.label}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || selectedSheets.length === 0}
                onClick={handlePreview}
                className="px-4 py-2 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-50"
              >
                {busy ? 'Checking...' : 'Step 2: Preview & Check Duplicates'}
              </button>
            </div>
          </div>

          {/* Step 2: Preview & Duplicate Check */}
          {preview && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Step 2: Preview &amp; Duplicate Check</h4>
                  <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap gap-3">
                    <span>Ready to import: <strong className="text-emerald-700 dark:text-emerald-400">{preview.validRows.length}</strong></span>
                    <span>Duplicates skipped: <strong className="text-amber-700 dark:text-amber-400">{preview.duplicateRows.length}</strong></span>
                    <span>Errors: <strong className="text-red-700 dark:text-red-400">{preview.errorRows.length}</strong></span>
                    <span>New customers to create: <strong className="text-indigo-700 dark:text-indigo-400">{preview.newCustomers.length}</strong></span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || preview.validRows.length === 0}
                  onClick={handleCommit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  <UploadCloud className="w-4 h-4" /> Approve &amp; Commit Import ({preview.validRows.length} rows)
                </button>
              </div>

              {preview.validRows.length > 0 && (
                <div className="overflow-x-auto max-h-64 border border-slate-200 dark:border-slate-700 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">Sheet / Row</th>
                        <th className="px-3 py-2">Job No</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Customer</th>
                        <th className="px-3 py-2">Description</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {preview.validRows.slice(0, 50).map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-1.5 text-slate-500 dark:text-slate-400">{r.sheet} #{r.rowNum}</td>
                          <td className="px-3 py-1.5 font-mono">{r.job_no}</td>
                          <td className="px-3 py-1.5 font-mono">{formatDDMMYYYY(r.job_date)}</td>
                          <td className="px-3 py-1.5 font-medium">{r.customer_name}</td>
                          <td className="px-3 py-1.5">{r.description}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatINR(r.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {preview.duplicateRows.length > 0 && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg text-xs">
                  <div className="font-semibold text-amber-900 dark:text-amber-200 mb-1">
                    Skipped Duplicates ({preview.duplicateRows.length}):
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-amber-800 dark:text-amber-300">
                    {preview.duplicateRows.slice(0, 10).map((d, i) => (
                      <li key={i}>{d.sheet} row {d.rowNum}: {d.job_no} — {d.duplicateReason}</li>
                    ))}
                  </ul>
                </div>
              )}

              {preview.errorRows.length > 0 && (
                <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs">
                  <div className="font-semibold text-red-900 dark:text-red-200 mb-1">
                    Rows with Errors ({preview.errorRows.length}):
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-red-800 dark:text-red-300">
                    {preview.errorRows.slice(0, 10).map((e, i) => (
                      <li key={i}>{e.sheet} row {e.rowNum}: {e.error}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
