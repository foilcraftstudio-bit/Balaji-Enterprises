import { useEffect, useRef, useState } from 'react';
import { Briefcase, Search, Users, X } from 'lucide-react';
import type { Customer, JobOrder } from '../types.ts';
import { apiFetch } from '../utils/api.ts';
import { formatINR } from '../utils/format.ts';
import { StatusBadge } from './StatusBadge.tsx';

export function GlobalSearch({
  refreshTick,
  onSelectCustomer,
  onSelectJob,
}: {
  refreshTick: number;
  onSelectCustomer: (customer: Customer) => void;
  onSelectJob: (job: JobOrder) => void;
}) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [jobs, setJobs] = useState<JobOrder[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debouncedQuery) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      apiFetch<Customer[]>('/api/customers'),
      apiFetch<JobOrder[]>('/api/jobs'),
    ])
      .then(([custList, jobList]) => {
        if (cancelled) return;
        setCustomers(custList);
        setJobs(jobList);
      })
      .catch(() => {
        // ignore transient search errors
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, refreshTick]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const q = debouncedQuery.toLowerCase();
  const matchedCustomers = q
    ? customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.phone || '').toLowerCase().includes(q)
        )
        .slice(0, 6)
    : [];

  const matchedJobs = q
    ? jobs
        .filter(
          (j) =>
            j.job_no.toLowerCase().includes(q) ||
            (j.customer_name || '').toLowerCase().includes(q) ||
            (j.customer_phone || '').toLowerCase().includes(q)
        )
        .slice(0, 6)
    : [];

  const showDropdown = open && query.trim().length > 0;

  return (
    <div ref={containerRef} className="relative w-full sm:w-72 md:w-80">
      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
      <input
        type="text"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        placeholder="Search customer, job no., phone..."
        aria-label="Global search"
        className="w-full pl-9 pr-8 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 rounded-lg focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setDebouncedQuery('');
            setOpen(false);
          }}
          aria-label="Clear search"
          className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {showDropdown && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {loading && matchedCustomers.length === 0 && matchedJobs.length === 0 ? (
            <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">Searching...</div>
          ) : !debouncedQuery ? (
            <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">Searching...</div>
          ) : matchedCustomers.length === 0 && matchedJobs.length === 0 ? (
            <div className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400 text-center">No results found</div>
          ) : (
            <>
              {matchedCustomers.length > 0 && (
                <div className="py-1.5">
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Users className="w-3 h-3" /> Customers ({matchedCustomers.length})
                  </div>
                  {matchedCustomers.map((c) => (
                    <button
                      key={`c-${c.id}`}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        setQuery('');
                        onSelectCustomer(c);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{c.name}</div>
                        <div className="text-slate-500 dark:text-slate-400 font-mono truncate">{c.phone || 'No phone'}</div>
                      </div>
                      <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400 shrink-0">
                        {formatINR(c.balance_due)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {matchedJobs.length > 0 && (
                <div className="py-1.5">
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Briefcase className="w-3 h-3" /> Jobs ({matchedJobs.length})
                  </div>
                  {matchedJobs.map((j) => (
                    <button
                      key={`j-${j.id}`}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        setQuery('');
                        onSelectJob(j);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-indigo-800 dark:text-indigo-300 truncate">
                          {j.job_no}{' '}
                          <span className="font-sans font-normal text-slate-700 dark:text-slate-300">· {j.customer_name}</span>
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 truncate">{j.description}</div>
                      </div>
                      <StatusBadge status={j.status} />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
