import { useEffect, useState } from 'react';
import type { BusinessSettings, Customer, JobOrder } from '../types.ts';
import {
  amountInWordsINR,
  formatDDMMYYYY,
  formatINR,
  getStateName,
  isValidIndianStateCode,
  todayISO,
} from '../utils/format.ts';

export function derivePlaceOfSupply(job: JobOrder | null, customer: Customer | null): string {
  if (job?.place_of_supply && isValidIndianStateCode(job.place_of_supply)) {
    return job.place_of_supply.trim();
  }
  const gstin = (customer?.gstin || job?.customer_gstin || '').trim();
  if (gstin.length >= 2) {
    const prefix = gstin.slice(0, 2);
    if (isValidIndianStateCode(prefix)) {
      return prefix;
    }
  }
  return '27';
}

export function PrintableJobDocuments({
  mode,
  job,
  customer,
  settings,
  invoiceDateIso = todayISO(),
}: {
  mode: 'ticket' | 'invoice';
  job: JobOrder;
  customer: Customer | null;
  settings: BusinessSettings | null;
  invoiceDateIso?: string;
}) {
  const rawLogo = (settings?.logo_data_url || '').trim();
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [rawLogo]);

  const showLogo = Boolean(rawLogo && rawLogo.startsWith('data:image/') && !logoLoadFailed);

  const ownStateCode = isValidIndianStateCode(settings?.state_code) ? settings!.state_code.trim() : '';
  const placeOfSupply = derivePlaceOfSupply(job, customer);
  const isIntraState = ownStateCode ? placeOfSupply === ownStateCode : true;

  const gstAmount = Number(job.gst_amount || 0);
  const cgstAmount = isIntraState ? Math.round((gstAmount / 2) * 100) / 100 : 0;
  const sgstAmount = isIntraState ? Math.round((gstAmount - cgstAmount) * 100) / 100 : 0;
  const igstAmount = isIntraState ? 0 : gstAmount;

  const legalName = settings?.business_name?.trim() || 'Balaji Enterprises';
  const tradeName = settings?.trade_name?.trim() || '';
  const businessGstin = settings?.gstin?.trim() || '';
  const businessAddress = settings?.address?.trim() || '';
  const businessPhone = settings?.phone?.trim() || '';
  const businessEmail = settings?.email?.trim() || '';
  const effectiveHsnSac = (job.hsn_sac || settings?.default_hsn_sac || '').trim();
  const bankDetails = settings?.bank_details?.trim() || '';
  const invoiceTerms = settings?.invoice_terms?.trim() || '';

  const customerGstin = (customer?.gstin || job.customer_gstin || '').trim();
  const customerAddress = (customer?.address || '').trim();
  const customerPhone = (customer?.phone || job.customer_phone || '').trim();

  if (mode === 'ticket') {
    return (
      <div className="print-only-container bg-white border border-slate-300 rounded-xl p-6 sm:p-8 max-w-[210mm] mx-auto text-slate-900 print:border-0 print:rounded-none print:p-0">
        <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap justify-between items-start gap-2">
          {showLogo ? (
            <div className="flex items-start gap-3">
              <img
                src={rawLogo}
                alt={`${legalName} logo`}
                onError={() => setLogoLoadFailed(true)}
                className="max-h-[25mm] w-auto max-w-[55mm] object-contain shrink-0"
              />
              <div>
                <div className="text-lg font-bold tracking-tight uppercase">{legalName}</div>
                {tradeName && <div className="text-xs text-slate-600">{tradeName}</div>}
                <div className="text-xs text-slate-600 mt-0.5">Production Job Ticket (No Pricing)</div>
              </div>
            </div>
          ) : (
            <div>
              <div className="text-lg font-bold tracking-tight uppercase">{legalName}</div>
              {tradeName && <div className="text-xs text-slate-600">{tradeName}</div>}
              <div className="text-xs text-slate-600 mt-0.5">Production Job Ticket (No Pricing)</div>
            </div>
          )}
          <div className="text-right text-xs">
            <div className="text-base font-bold text-slate-900">{job.job_no}</div>
            <div>Job Date: {formatDDMMYYYY(job.job_date)}</div>
            <div className="font-semibold">Delivery Due: {formatDDMMYYYY(job.delivery_date)}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 py-4 border-b border-slate-300 text-xs">
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500">Customer</div>
            <div className="text-sm font-bold text-slate-900 mt-0.5">
              {customer?.name || job.customer_name || `Customer #${job.customer_id}`}
            </div>
            {customer?.contact_person && (
              <div className="text-slate-700">Attn: {customer.contact_person}</div>
            )}
            {customerPhone && <div className="text-slate-700">Phone: {customerPhone}</div>}
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500">Order Status</div>
            <div className="text-sm font-bold text-slate-900 mt-0.5">{job.status}</div>
            <div className="text-slate-700">Product Type: {job.product_type}</div>
          </div>
        </div>

        <table className="w-full text-xs border border-slate-400 mt-4 border-collapse">
          <tbody>
            <tr className="border-b border-slate-300">
              <th className="w-40 text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                Job Description
              </th>
              <td className="px-3 py-2 font-medium">{job.description}</td>
            </tr>
            <tr className="border-b border-slate-300">
              <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                Size
              </th>
              <td className="px-3 py-2">{job.size || '-'}</td>
            </tr>
            <tr className="border-b border-slate-300">
              <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                Paper / Material
              </th>
              <td className="px-3 py-2">{job.material || '-'}</td>
            </tr>
            <tr className="border-b border-slate-300">
              <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                Quantity
              </th>
              <td className="px-3 py-2 font-bold text-sm">
                {job.quantity.toLocaleString('en-IN')}
              </td>
            </tr>
            <tr>
              <th className="text-left px-3 py-2 bg-slate-100 font-semibold border-r border-slate-300">
                Special Notes
              </th>
              <td className="px-3 py-2 whitespace-pre-wrap">{job.notes || 'None'}</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-5">
          <div className="text-xs font-bold uppercase text-slate-700 mb-1.5">
            Production Notes / Machine &amp; Foil Details
          </div>
          <div className="border border-slate-400 rounded p-3 space-y-6">
            <div className="border-b border-dashed border-slate-300 h-5" />
            <div className="border-b border-dashed border-slate-300 h-5" />
            <div className="border-b border-dashed border-slate-300 h-5" />
            <div className="border-b border-dashed border-slate-300 h-5" />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 mt-10 pt-4 text-xs text-center">
          <div className="border-t border-slate-500 pt-1.5 font-medium">Operator Sign-off</div>
          <div className="border-t border-slate-500 pt-1.5 font-medium">QC Checked By</div>
          <div className="border-t border-slate-500 pt-1.5 font-medium">Dispatch Sign-off</div>
        </div>
      </div>
    );
  }

  const businessDetailsBlock = (
    <>
      <div className="text-xl font-bold tracking-tight uppercase">{legalName}</div>
      {tradeName && (
        <div className="text-xs font-medium text-slate-600 mt-0.5">
          Trade Name: {tradeName}
        </div>
      )}
      <div className="text-xs text-slate-700 mt-1 whitespace-pre-line">
        {businessAddress || '[Address — fill in Admin > Settings]'}
      </div>
      <div className="text-xs text-slate-700 mt-1 space-x-3">
        <span>
          <strong>GSTIN:</strong>{' '}
          {businessGstin || '[GSTIN — fill in Admin > Settings]'}
        </span>
        <span>
          <strong>State:</strong>{' '}
          {ownStateCode ? getStateName(ownStateCode) : '[State Code Missing]'}
        </span>
      </div>
      <div className="text-xs text-slate-600 mt-0.5 space-x-3">
        <span>Phone: {businessPhone || '[Phone]'}</span>
        <span>Email: {businessEmail || '[Email]'}</span>
      </div>
    </>
  );

  return (
    <div className="print-only-container bg-white border border-slate-300 rounded-xl p-6 sm:p-8 max-w-[210mm] mx-auto text-slate-900 print:border-0 print:rounded-none print:p-0">
      {/* GST Tax Invoice Header */}
      <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap justify-between items-start gap-3">
        {showLogo ? (
          <div className="flex items-start gap-3 max-w-lg">
            <img
              src={rawLogo}
              alt={`${legalName} logo`}
              onError={() => setLogoLoadFailed(true)}
              className="max-h-[25mm] w-auto max-w-[55mm] object-contain shrink-0"
            />
            <div className="max-w-md">{businessDetailsBlock}</div>
          </div>
        ) : (
          <div className="max-w-md">{businessDetailsBlock}</div>
        )}

        <div className="text-right text-xs">
          <div className="text-sm font-bold uppercase tracking-wide text-slate-900 border border-slate-800 px-2.5 py-1 inline-block mb-2">
            Tax Invoice
          </div>
          <div>
            <strong>Invoice No:</strong>{' '}
            <span className="font-mono">
              {job.invoice_no || '[Assigned on Print Invoice]'}
            </span>
          </div>
          <div>
            <strong>Invoice Date:</strong> {formatDDMMYYYY(invoiceDateIso)}
          </div>
          <div>
            <strong>Job Ref:</strong> {job.job_no} ({formatDDMMYYYY(job.job_date)})
          </div>
          <div>
            <strong>Place of Supply:</strong> {getStateName(placeOfSupply)}
          </div>
        </div>
      </div>

      {/* Bill To */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-3 border-b border-slate-300 text-xs">
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500">Billed To</div>
          <div className="text-sm font-bold text-slate-900 mt-0.5">
            {customer?.name || job.customer_name || `Customer #${job.customer_id}`}
          </div>
          {customerAddress && (
            <div className="text-slate-700 whitespace-pre-line">{customerAddress}</div>
          )}
          {customerPhone && <div className="text-slate-700">Phone: {customerPhone}</div>}
          <div className="text-slate-800 mt-0.5">
            <strong>GSTIN:</strong>{' '}
            {customerGstin || 'Unregistered Customer (No GSTIN)'}
          </div>
        </div>
        <div className="sm:text-right">
          <div className="text-[10px] font-bold uppercase text-slate-500">Job Details</div>
          <div className="text-slate-700 mt-0.5">Product: {job.product_type}</div>
          <div className="text-slate-700">
            Size / Material: {job.size || '-'} · {job.material || '-'}
          </div>
          <div className="text-slate-700">
            Delivery Date: {formatDDMMYYYY(job.delivery_date)}
          </div>
        </div>
      </div>

      {/* Item Table */}
      <table className="w-full text-xs border border-slate-400 mt-4 border-collapse">
        <thead className="bg-slate-100">
          <tr className="border-b border-slate-400">
            <th className="text-left px-2.5 py-2 border-r border-slate-300 w-10">#</th>
            <th className="text-left px-2.5 py-2 border-r border-slate-300">
              Description of Goods / Services
            </th>
            <th className="text-center px-2.5 py-2 border-r border-slate-300 w-24">
              HSN / SAC
            </th>
            <th className="text-right px-2.5 py-2 border-r border-slate-300 w-20">Qty</th>
            <th className="text-right px-2.5 py-2 border-r border-slate-300 w-24">Rate</th>
            <th className="text-right px-2.5 py-2 w-28">Taxable Value</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-slate-300">
            <td className="px-2.5 py-2.5 border-r border-slate-300 align-top">1</td>
            <td className="px-2.5 py-2.5 border-r border-slate-300 align-top">
              <div className="font-semibold text-slate-900">
                {job.product_type} — {job.description}
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                Size: {job.size || '-'} | Material: {job.material || '-'}
              </div>
            </td>
            <td className="px-2.5 py-2.5 border-r border-slate-300 text-center font-mono align-top">
              {effectiveHsnSac || '-'}
            </td>
            <td className="px-2.5 py-2.5 border-r border-slate-300 text-right align-top">
              {job.quantity.toLocaleString('en-IN')}
            </td>
            <td className="px-2.5 py-2.5 border-r border-slate-300 text-right align-top">
              {formatINR(job.rate)}
            </td>
            <td className="px-2.5 py-2.5 text-right font-medium align-top">
              {formatINR(job.amount)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Totals & Tax Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 border-x border-b border-slate-400 text-xs">
        <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-300 flex flex-col justify-between">
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500">
              Invoice Total (In Words)
            </div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {amountInWordsINR(job.total)}
            </div>
          </div>
          <div className="text-[10px] text-slate-500 mt-3">
            Confirm HSN/SAC code and GST rate with your CA.
          </div>
        </div>

        <div className="p-3 space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-600">Taxable Amount</span>
            <span className="font-medium">{formatINR(job.amount)}</span>
          </div>
          {isIntraState ? (
            <>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  CGST @ {(Number(job.gst_percent || 0) / 2).toFixed(1).replace(/\.0$/, '')}%
                </span>
                <span>{formatINR(cgstAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  SGST @ {(Number(job.gst_percent || 0) / 2).toFixed(1).replace(/\.0$/, '')}%
                </span>
                <span>{formatINR(sgstAmount)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between">
              <span className="text-slate-600">IGST @ {job.gst_percent}%</span>
              <span>{formatINR(igstAmount)}</span>
            </div>
          )}
          <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-bold text-slate-900">
            <span>Grand Total</span>
            <span>{formatINR(job.total)}</span>
          </div>
        </div>
      </div>

      {/* Bank Details, Terms & Signatory */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-x border-b border-slate-400 text-xs">
        <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-300">
          <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">Bank Details</div>
          <div className="whitespace-pre-line text-slate-700">
            {bankDetails || '[Bank Name / Account No / IFSC — fill in Admin > Settings]'}
          </div>
        </div>
        <div className="p-3 border-b sm:border-b-0 sm:border-r border-slate-300">
          <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
            Terms &amp; Conditions
          </div>
          <div className="whitespace-pre-line text-slate-700">
            {invoiceTerms || '[Invoice Terms — fill in Admin > Settings]'}
          </div>
        </div>
        <div className="p-3 flex flex-col justify-between text-right min-h-[92px]">
          <div className="font-semibold text-slate-900">For {legalName}</div>
          <div className="pt-8 text-slate-700 font-medium">Authorised Signatory</div>
        </div>
      </div>
    </div>
  );
}
