import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit3, FilePlus, FileText, GitCompare, Plus, Trash2, UploadCloud } from 'lucide-react';
import { where } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  appendAuditLog,
  clampStr,
  cleanId,
  createNotification,
  createRecord,
  listCollection,
  triggerStorageFileDownload,
  tsToIso,
  updateRecord,
  uploadFileToFirebaseStorage,
} from '../../lib/crmStore.ts';
import { exportAnalysisReportPDF } from '../../lib/exporters.ts';
import { formatDate, formatINR } from '../../lib/utils.ts';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  Input,
  Label,
  Select,
  StatusText,
  Table,
  Td,
  Textarea,
  Th,
} from '../ui/primitives.tsx';

const BUREAUS = ['TransUnion CIBIL', 'Experian', 'Equifax', 'CRIF High Mark'];
const ACCOUNT_CATEGORIES = [
  'Personal Loan',
  'Credit Card',
  'Home Loan',
  'Business Loan',
  'Vehicle Loan',
  'Gold Loan',
  'Consumer Loan',
  'Other Loans',
];
const ISSUE_CATEGORIES = [
  'Written-off',
  'Settled',
  'Post Written-off Settled',
  'Overdue',
  'Suit Filed',
  'Incorrect DPD',
  'Wrong Account Mapping',
  'Duplicate Loan Account',
  'Wrong PAN Mapping',
  'Closed Account Reporting Error',
  'NOC Not Updated',
  'Incorrect Outstanding Balance',
  'Incorrect Ownership',
  'Other Reporting Errors',
];

function maskAcct(raw: string): string {
  const clean = raw.replace(/\s+/g, '');
  if (clean.length <= 4) return `XXXX${clean}`;
  return `XXXX${clean.slice(-4)}`;
}

interface BatchBureauEntry {
  bureauName: string;
  file: File | null;
  referenceNumber: string;
  creditScore: string;
}

const initialBatchBureaus = (): BatchBureauEntry[] =>
  BUREAUS.map((bureauName) => ({
    bureauName,
    file: null,
    referenceNumber: '',
    creditScore: '',
  }));

export function CreditReportsView() {
  const { user, notify } = useAuth();
  const [reports, setReports] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [filterCustomerId, setFilterCustomerId] = useState('all');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareCustomerId, setCompareCustomerId] = useState('all');
  const [compareIds, setCompareIds] = useState<[string, string]>(['', '']);
  const [busy, setBusy] = useState(false);

  const [customerId, setCustomerId] = useState('');
  const [bureauName, setBureauName] = useState('TransUnion CIBIL');
  const [reportDate, setReportDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [creditScore, setCreditScore] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [allowDownload, setAllowDownload] = useState(true);

  const [batchCustomerId, setBatchCustomerId] = useState('');
  const [batchDate, setBatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [batchNotes, setBatchNotes] = useState('');
  const [batchAllowDownload, setBatchAllowDownload] = useState(true);
  const [batchEntries, setBatchEntries] = useState<BatchBureauEntry[]>(initialBatchBureaus);

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const repConstraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('customerId', '==', user.customerId || user.uid)];

      const [r, acc] = await Promise.all([
        listCollection('credit_reports', repConstraints),
        listCollection('credit_accounts', repConstraints).catch(() => []),
      ]);
      setReports([...r].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));
      setAccounts(acc);

      if (user.role !== 'customer') {
        const custConstraints = isStaff ? [] : [where('partnerUid', '==', user.uid)];
        const c = await listCollection('customers', custConstraints).catch(() => []);
        setCustomers(c);
      }
    } catch (e: any) {
      notify(e.message || 'Could not load credit reports', 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role, user?.customerId]);

  const custMap = new Map(customers.map((c) => [c.id, c]));

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const targetCust = custMap.get(customerId);
    if (!targetCust) {
      notify('Please select a valid customer.', 'error');
      return;
    }

    setBusy(true);
    try {
      let storagePath = '';
      let fileName = '';
      if (file) {
        const up = await uploadFileToFirebaseStorage({
          folder: 'credit_reports',
          customerUidOrId: targetCust.ownerUid || targetCust.id,
          customerUid: targetCust.ownerUid || '',
          customerEmail: targetCust.email || '',
          partnerUid: targetCust.partnerUid || '',
          file,
        });
        storagePath = up.storagePath;
        fileName = up.fileName;
      }

      const priorSameBureau = reports.filter(
        (r) => r.customerId === targetCust.id && r.bureauName === bureauName
      ).length;
      const versionNumber = priorSameBureau + 1;

      const id = cleanId('RPT');
      const reportCode = `MSI-RPT-${Math.floor(10000 + Math.random() * 89999)}`;
      const parsedScore = creditScore.trim() ? Number(creditScore) : null;

      await createRecord('credit_reports', id, {
        reportCode,
        customerId: targetCust.id,
        customerUid: clampStr(targetCust.ownerUid || '', 128),
        partnerUid: clampStr(targetCust.partnerUid || '', 128),
        bureauName,
        reportDate: clampStr(reportDate, 20),
        referenceNumber: clampStr(referenceNumber || reportCode, 64),
        creditScore: parsedScore && parsedScore >= 300 && parsedScore <= 900 ? parsedScore : null,
        versionNumber,
        fileName: clampStr(fileName, 200),
        storagePath: clampStr(storagePath, 400),
        allowCustomerDownload: Boolean(allowDownload),
        uploadedByUid: user.uid,
        notes: clampStr(notes, 1000),
        isDemo: false,
      });

      await appendAuditLog({
        action: 'UPLOAD_CREDIT_REPORT',
        entityType: 'credit_reports',
        entityId: id,
        userRole: user.role,
        summary: `Uploaded ${reportCode} (${bureauName} v${versionNumber}) for ${targetCust.fullName}`,
      });

      if (targetCust.ownerUid) {
        await createNotification({
          userUid: targetCust.ownerUid,
          targetRole: 'customer',
          eventType: 'Credit Report Uploaded',
          title: `${bureauName} Report Ready`,
          message: `Report ${reportCode} (v${versionNumber}) has been uploaded to your portal.`,
        }).catch(() => {});
      }

      notify(`Uploaded ${reportCode} (v${versionNumber}) to Firebase.`);
      setUploadOpen(false);
      setReferenceNumber('');
      setCreditScore('');
      setNotes('');
      setFile(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Upload failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBatchUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const targetCust = custMap.get(batchCustomerId);
    if (!targetCust) {
      notify('Please select a customer first.', 'error');
      return;
    }
    const selectedEntries = batchEntries.filter((entry) => entry.file !== null);
    if (selectedEntries.length === 0) {
      notify('Attach at least one Credit Bureau PDF file to upload.', 'error');
      return;
    }

    setBusy(true);
    try {
      let uploadedCount = 0;
      for (const entry of selectedEntries) {
        if (!entry.file) continue;
        const up = await uploadFileToFirebaseStorage({
          folder: 'credit_reports',
          customerUidOrId: targetCust.ownerUid || targetCust.id,
          customerUid: targetCust.ownerUid || '',
          customerEmail: targetCust.email || '',
          partnerUid: targetCust.partnerUid || '',
          file: entry.file,
        });
        const priorSameBureau =
          reports.filter(
            (r) => r.customerId === targetCust.id && r.bureauName === entry.bureauName
          ).length + 1;
        const id = cleanId('RPT');
        const reportCode = `MSI-RPT-${Math.floor(10000 + Math.random() * 89999)}`;
        const parsedScore = entry.creditScore.trim() ? Number(entry.creditScore) : null;

        await createRecord('credit_reports', id, {
          reportCode,
          customerId: targetCust.id,
          customerUid: clampStr(targetCust.ownerUid || '', 128),
          partnerUid: clampStr(targetCust.partnerUid || '', 128),
          bureauName: entry.bureauName,
          reportDate: clampStr(batchDate, 20),
          referenceNumber: clampStr(entry.referenceNumber || reportCode, 64),
          creditScore: parsedScore && parsedScore >= 300 && parsedScore <= 900 ? parsedScore : null,
          versionNumber: priorSameBureau,
          fileName: clampStr(up.fileName, 200),
          storagePath: clampStr(up.storagePath, 400),
          allowCustomerDownload: Boolean(batchAllowDownload),
          uploadedByUid: user.uid,
          notes: clampStr(batchNotes, 1000),
          isDemo: false,
        });
        uploadedCount++;
      }

      await appendAuditLog({
        action: 'UPLOAD_4_BUREAU_REPORTS',
        entityType: 'credit_reports',
        entityId: targetCust.id,
        userRole: user.role,
        summary: `Uploaded ${uploadedCount} bureau PDF(s) for ${targetCust.fullName}`,
      });

      if (targetCust.ownerUid) {
        await createNotification({
          userUid: targetCust.ownerUid,
          targetRole: 'customer',
          eventType: 'Credit Reports Uploaded',
          title: `${uploadedCount} Bureau Credit Report(s) Uploaded`,
          message: `Your advisor uploaded ${uploadedCount} bureau credit report PDF(s) for download.`,
        }).catch(() => {});
      }

      notify(`Uploaded ${uploadedCount} credit bureau PDF report(s) successfully.`);
      setBatchOpen(false);
      setBatchEntries(initialBatchBureaus());
      setBatchNotes('');
      load();
    } catch (err: any) {
      notify(err.message || 'Batch upload failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (report: any) => {
    try {
      if (user?.role === 'customer' && !report.allowCustomerDownload) {
        notify('Advisor has not yet enabled download permission for this report.', 'error');
        return;
      }
      if (!report.storagePath) {
        notify(`Reference Record: ${report.reportCode} — metadata only (no PDF attached).`);
        return;
      }
      await triggerStorageFileDownload(report.storagePath, report.fileName || `${report.reportCode}.pdf`);
    } catch (e: any) {
      notify(e.message || 'Download blocked or file missing.', 'error');
    }
  };

  const toggleDownloadPerm = async (report: any) => {
    try {
      await updateRecord('credit_reports', report.id, {
        allowCustomerDownload: !report.allowCustomerDownload,
      });
      notify('Customer download permission updated.');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const visibleReports = useMemo(() => {
    if (user?.role === 'customer' || filterCustomerId === 'all') return reports;
    return reports.filter((r) => r.customerId === filterCustomerId);
  }, [reports, filterCustomerId, user?.role]);

  const latestByBureau = useMemo(() => {
    return BUREAUS.map((bureau) => {
      const match = visibleReports.find((r) => r.bureauName === bureau);
      return { bureau, report: match || null };
    });
  }, [visibleReports]);

  const comparableReports =
    compareCustomerId === 'all'
      ? reports
      : reports.filter((r) => r.customerId === compareCustomerId);

  const repA = comparableReports.find((r) => r.id === compareIds[0]);
  const repB = comparableReports.find((r) => r.id === compareIds[1]);

  const summarizeReportTradelines = (reportId: string) => {
    const list = accounts.filter((a) => a.creditReportId === reportId);
    return {
      count: list.length,
      sanctioned: list.reduce((s, a) => s + Number(a.sanctionedAmount || 0), 0),
      balance: list.reduce((s, a) => s + Number(a.currentBalance || 0), 0),
      overdue: list.reduce((s, a) => s + Number(a.overdueAmount || 0), 0),
      writtenOff: list.reduce((s, a) => s + Number(a.totalWrittenOff || 0), 0),
    };
  };

  const tradA = repA ? summarizeReportTradelines(repA.id) : null;
  const tradB = repB ? summarizeReportTradelines(repB.id) : null;
  const scoreDelta =
    repA?.creditScore && repB?.creditScore
      ? Number(repB.creditScore) - Number(repA.creditScore)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            4-Bureau Credit Report Repository
          </h2>
          <p className="text-xs text-slate-500">
            Manually uploaded TransUnion CIBIL, Experian, Equifax &amp; CRIF High Mark PDFs for customer &amp; advisor review
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user?.role !== 'customer' && customers.length > 0 && (
            <Select
              className="h-9 w-52 text-xs"
              value={filterCustomerId}
              onChange={(e) => setFilterCustomerId(e.target.value)}
            >
              <option value="all">All Customers ({reports.length})</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.customerCode})
                </option>
              ))}
            </Select>
          )}
          {reports.length >= 2 && (
            <Button variant="outline" onClick={() => setCompareOpen(true)}>
              <GitCompare className="w-4 h-4" /> Compare Reports
            </Button>
          )}
          {user?.role !== 'customer' && (
            <>
              <Button variant="emerald" onClick={() => setBatchOpen(true)}>
                <UploadCloud className="w-4 h-4" /> Upload 4 Bureaus PDFs
              </Button>
              <Button onClick={() => setUploadOpen(true)}>
                <FilePlus className="w-4 h-4" /> Single Bureau Upload
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 4-Bureau Quick PDF Cards (Customer or Selected Customer) */}
      {(user?.role === 'customer' || filterCustomerId !== 'all') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {latestByBureau.map(({ bureau, report }, idx) => {
            const topBars = ['bg-blue-600', 'bg-emerald-600', 'bg-indigo-600', 'bg-amber-500'];
            const canDownload =
              Boolean(report?.storagePath) &&
              (user?.role !== 'customer' || Boolean(report?.allowCustomerDownload));
            return (
              <div
                key={bureau}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col justify-between"
              >
                <div className={`h-1 w-full ${topBars[idx % topBars.length]}`} />
                <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-900">{bureau}</p>
                    {report ? (
                      <>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {report.reportCode} · {formatDate(report.reportDate)}
                        </p>
                        <p className="text-xs font-semibold text-blue-900 mt-1">
                          Score: <span className="font-mono">{report.creditScore ?? '—'}</span> · v{report.versionNumber}
                        </p>
                        {report.fileName && (
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">{report.fileName}</p>
                        )}
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-400 mt-1">No PDF uploaded yet</p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant={canDownload ? 'outline' : 'ghost'}
                    className="w-full"
                    disabled={!canDownload}
                    onClick={() => report && handleDownload(report)}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-700" />
                    <span>
                      {!report
                        ? 'Awaiting Upload'
                        : !report.storagePath
                        ? 'No PDF Attached'
                        : user?.role === 'customer' && !report.allowCustomerDownload
                        ? 'Approval Pending'
                        : 'Download PDF'}
                    </span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Card accent="emerald">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Report Code</Th>
                {user?.role !== 'customer' && <Th>Customer</Th>}
                <Th>Bureau &amp; PDF File</Th>
                <Th>Report Date</Th>
                <Th>Reference No.</Th>
                <Th>Recorded Score</Th>
                <Th>Version</Th>
                <Th>Customer Download</Th>
                <Th className="text-right">File</Th>
              </tr>
            </thead>
            <tbody>
              {visibleReports.map((r) => {
                const sc = Number(r.creditScore || 0);
                const scoreColor = !sc
                  ? 'text-slate-400'
                  : sc >= 720
                  ? 'text-emerald-700'
                  : sc >= 620
                  ? 'text-amber-700'
                  : 'text-rose-700';
                return (
                  <tr key={r.id} className="hover:bg-emerald-50/35 transition-colors">
                    <Td className="font-mono text-xs font-bold text-emerald-800">{r.reportCode}</Td>
                    {user?.role !== 'customer' && (
                      <Td className="text-xs font-medium">
                        {custMap.get(r.customerId)?.fullName || r.customerId}
                      </Td>
                    )}
                    <Td className="text-xs">
                      <p className="font-semibold text-indigo-800">{r.bureauName}</p>
                      {r.fileName && (
                        <p className="text-[11px] text-slate-500 truncate max-w-[180px]">{r.fileName}</p>
                      )}
                    </Td>
                    <Td className="font-mono text-xs">{formatDate(r.reportDate)}</Td>
                    <Td className="font-mono text-xs">{r.referenceNumber}</Td>
                    <Td className={`font-mono tabular-nums font-bold ${scoreColor}`}>
                      {r.creditScore ?? '—'}
                    </Td>
                    <Td className="font-mono text-xs">v{r.versionNumber}</Td>
                    <Td>
                      {(user?.role === 'admin' || user?.role === 'employee') ? (
                        <button
                          type="button"
                          onClick={() => toggleDownloadPerm(r)}
                          className="text-xs underline text-blue-800 cursor-pointer"
                        >
                          {r.allowCustomerDownload ? 'Allowed (Revoke)' : 'Restricted (Enable)'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {r.allowCustomerDownload ? 'Approved' : 'Restricted'}
                        </span>
                      )}
                    </Td>
                    <Td className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          !r.storagePath || (user?.role === 'customer' && !r.allowCustomerDownload)
                        }
                        onClick={() => handleDownload(r)}
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-700" />
                        {r.storagePath ? 'Download PDF' : 'No PDF'}
                      </Button>
                    </Td>
                  </tr>
                );
              })}
              {visibleReports.length === 0 && (
                <tr>
                  <Td colSpan={9 as any} className="text-center py-8 text-xs text-slate-500">
                    No credit reports uploaded yet.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* Single Manual Upload Modal */}
      <Dialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Manual Credit Report Upload"
        subtitle="Files upload securely to encrypted Firebase Storage. Customers can download approved PDFs."
      >
        <form onSubmit={handleUpload} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Customer *</Label>
              <Select required value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Select Customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Credit Bureau *</Label>
              <Select value={bureauName} onChange={(e) => setBureauName(e.target.value)}>
                {BUREAUS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Report Date *</Label>
              <Input type="date" required value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
            </div>
            <div>
              <Label>Report Reference / ECN Number *</Label>
              <Input required placeholder="e.g. ECN-8942019482" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} />
            </div>
            <div>
              <Label>Score on Report (Manual Entry)</Label>
              <Input type="number" min={300} max={900} placeholder="e.g. 645" value={creditScore} onChange={(e) => setCreditScore(e.target.value)} />
            </div>
            <div>
              <Label>Report PDF / Image *</Label>
              <Input required type="file" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </div>
          </div>
          <div>
            <Label>Upload Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={allowDownload}
              onChange={(e) => setAllowDownload(e.target.checked)}
              className="accent-blue-800"
            />
            <span>Allow Customer to download this PDF in Customer Portal</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Uploading...' : 'Upload Report'}</Button>
          </div>
        </form>
      </Dialog>

      {/* Batch 4-Bureaus PDF Upload Modal */}
      <Dialog
        open={batchOpen}
        onClose={() => setBatchOpen(false)}
        title="Upload 4 Bureaus Credit Reports (PDF)"
        subtitle="Upload TransUnion CIBIL, Experian, Equifax, and CRIF High Mark PDFs together for a customer"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleBatchUpload} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Customer *</Label>
              <Select
                required
                value={batchCustomerId}
                onChange={(e) => setBatchCustomerId(e.target.value)}
              >
                <option value="">Select Customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Report Date *</Label>
              <Input
                type="date"
                required
                value={batchDate}
                onChange={(e) => setBatchDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {batchEntries.map((entry, idx) => (
              <div
                key={entry.bureauName}
                className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2.5"
              >
                <p className="text-xs font-bold text-blue-950">{entry.bureauName}</p>
                <div>
                  <Label>Select PDF File</Label>
                  <Input
                    type="file"
                    accept=".pdf,image/*"
                    onChange={(e) => {
                      const picked = e.target.files?.[0] || null;
                      setBatchEntries((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, file: picked } : it))
                      );
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>Ref / ECN No.</Label>
                    <Input
                      placeholder="Optional"
                      value={entry.referenceNumber}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBatchEntries((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, referenceNumber: val } : it))
                        );
                      }}
                    />
                  </div>
                  <div>
                    <Label>Score</Label>
                    <Input
                      type="number"
                      min={300}
                      max={900}
                      placeholder="e.g. 680"
                      value={entry.creditScore}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBatchEntries((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, creditScore: val } : it))
                        );
                      }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div>
            <Label>Batch Notes (Optional)</Label>
            <Input
              placeholder="e.g. Initial 4-bureau onboarding PDF set"
              value={batchNotes}
              onChange={(e) => setBatchNotes(e.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={batchAllowDownload}
              onChange={(e) => setBatchAllowDownload(e.target.checked)}
              className="accent-emerald-700"
            />
            <span>Enable Customer PDF download for all uploaded bureau reports</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setBatchOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={busy}>
              {busy ? 'Uploading PDFs...' : 'Upload Selected Bureau PDFs'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Enhanced Manual Report Comparison Modal */}
      <Dialog
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="Manual Historical Report Comparison"
        subtitle="Compare scores, metadata, and captured loan exposure across two historical bureau reports"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          {user?.role !== 'customer' && customers.length > 0 && (
            <div>
              <Label>Scope Comparison by Customer</Label>
              <Select
                value={compareCustomerId}
                onChange={(e) => {
                  setCompareCustomerId(e.target.value);
                  setCompareIds(['', '']);
                }}
              >
                <option value="all">All Customers</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Baseline Report (Earlier)</Label>
              <Select value={compareIds[0]} onChange={(e) => setCompareIds([e.target.value, compareIds[1]])}>
                <option value="">Select Report A...</option>
                {comparableReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.reportCode} · {r.bureauName} ({r.reportDate})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Subsequent Report (Latest)</Label>
              <Select value={compareIds[1]} onChange={(e) => setCompareIds([compareIds[0], e.target.value])}>
                <option value="">Select Report B...</option>
                {comparableReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.reportCode} · {r.bureauName} ({r.reportDate})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {repA && repB && tradA && tradB && (
            <>
              {repA.customerId !== repB.customerId && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Note: These two reports belong to different customers. Filter by Customer above for an accurate longitudinal comparison.
                </p>
              )}
              <Table>
                <thead>
                  <tr>
                    <Th>Metric</Th>
                    <Th>{repA.reportCode}</Th>
                    <Th>{repB.reportCode}</Th>
                    <Th>Delta / Change</Th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <Td>Bureau</Td>
                    <Td>{repA.bureauName}</Td>
                    <Td>{repB.bureauName}</Td>
                    <Td className="text-xs text-slate-500">
                      {repA.bureauName === repB.bureauName ? 'Same Bureau' : 'Cross-Bureau'}
                    </Td>
                  </tr>
                  <tr>
                    <Td>Report Date</Td>
                    <Td className="font-mono text-xs">{repA.reportDate}</Td>
                    <Td className="font-mono text-xs">{repB.reportDate}</Td>
                    <Td className="font-mono text-xs">v{repA.versionNumber} → v{repB.versionNumber}</Td>
                  </tr>
                  <tr>
                    <Td>Score Recorded</Td>
                    <Td className="font-mono font-bold">{repA.creditScore ?? '—'}</Td>
                    <Td className="font-mono font-bold">{repB.creditScore ?? '—'}</Td>
                    <Td className="font-mono font-bold">
                      {scoreDelta === null ? (
                        '—'
                      ) : (
                        <span className={scoreDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                          {scoreDelta >= 0 ? `+${scoreDelta} pts` : `${scoreDelta} pts`}
                        </span>
                      )}
                    </Td>
                  </tr>
                  <tr>
                    <Td>Captured Tradelines</Td>
                    <Td className="font-mono">{tradA.count}</Td>
                    <Td className="font-mono">{tradB.count}</Td>
                    <Td className="font-mono text-xs">{tradB.count - tradA.count}</Td>
                  </tr>
                  <tr>
                    <Td>Total Current Balance</Td>
                    <Td className="font-mono text-xs">{formatINR(tradA.balance)}</Td>
                    <Td className="font-mono text-xs">{formatINR(tradB.balance)}</Td>
                    <Td className="font-mono text-xs">{formatINR(tradB.balance - tradA.balance)}</Td>
                  </tr>
                  <tr>
                    <Td>Total Overdue Exposure</Td>
                    <Td className="font-mono text-xs text-rose-700">{formatINR(tradA.overdue)}</Td>
                    <Td className="font-mono text-xs text-rose-700">{formatINR(tradB.overdue)}</Td>
                    <Td className="font-mono text-xs font-semibold">
                      <span className={tradB.overdue <= tradA.overdue ? 'text-emerald-700' : 'text-rose-700'}>
                        {formatINR(tradB.overdue - tradA.overdue)}
                      </span>
                    </Td>
                  </tr>
                  <tr>
                    <Td>Total Written-Off</Td>
                    <Td className="font-mono text-xs">{formatINR(tradA.writtenOff)}</Td>
                    <Td className="font-mono text-xs">{formatINR(tradB.writtenOff)}</Td>
                    <Td className="font-mono text-xs">{formatINR(tradB.writtenOff - tradA.writtenOff)}</Td>
                  </tr>
                </tbody>
              </Table>
            </>
          )}
        </div>
      </Dialog>
    </div>
  );
}

// ==================== CREDIT ANALYSIS & LOAN ACCOUNTS VIEW ====================

interface DraftErrorItem {
  issueCategory: string;
  severity: string;
  description: string;
  supportingEvidence: string;
  correctionRecommendation: string;
}

const emptyDraftError = (): DraftErrorItem => ({
  issueCategory: 'NOC Not Updated',
  severity: 'high',
  description: '',
  supportingEvidence: '',
  correctionRecommendation: '',
});

export function ReportAnalysisView({ accountsOnly = false }: { accountsOnly?: boolean }) {
  const { user, notify } = useAuth();
  const [analyses, setAnalyses] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);

  const [accountModal, setAccountModal] = useState(false);
  const [editAccount, setEditAccount] = useState<any>(null);
  const [editAccountForm, setEditAccountForm] = useState({
    accountStatus: 'Active',
    paymentStatus: 'Regular',
    currentBalance: '0',
    overdueAmount: '0',
    remarks: '',
  });
  const [analysisModal, setAnalysisModal] = useState(false);
  const [pdfUploadOpen, setPdfUploadOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfForm, setPdfForm] = useState({
    customerId: '',
    creditReportId: 'STANDALONE',
    reportTitle: 'Comprehensive 4-Bureau Credit Analysis Report',
    reportDate: new Date().toISOString().slice(0, 10),
    summaryObservations: '',
    recommendations: '',
    allowCustomerDownload: true,
  });
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [analysisFile, setAnalysisFile] = useState<File | null>(null);

  const [accForm, setAccForm] = useState({
    creditReportId: '',
    customerId: '',
    accountCategory: 'Personal Loan',
    bankName: '',
    accountNumberMasked: '',
    ownership: 'Individual',
    sanctionedAmount: '0',
    currentBalance: '0',
    overdueAmount: '0',
    paymentStatus: 'Regular',
    accountStatus: 'Active',
    totalWrittenOff: '0',
    settledAmount: '0',
    suitFiledStatus: 'None',
    dpdHistory: '000/000/000',
    lastPaymentDate: '',
    remarks: '',
  });

  const [anlForm, setAnlForm] = useState({
    customerId: '',
    creditReportId: 'STANDALONE',
    reportTitle: '',
    reportDate: new Date().toISOString().slice(0, 10),
    summaryObservations: '',
    recommendations: '',
    totalAccountsReviewed: 1,
    allowCustomerDownload: true,
  });
  const [errorsList, setErrorsList] = useState<DraftErrorItem[]>([emptyDraftError()]);

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const baseConstraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('customerId', '==', user.customerId || user.uid)];

      const anlConstraints =
        user.role === 'customer'
          ? [
              where('customerId', '==', user.customerId || user.uid),
              where('status', '==', 'completed'),
              where('allowCustomerDownload', '==', true),
            ]
          : baseConstraints;

      const [anl, acc, rpt] = await Promise.all([
        listCollection('report_analyses', anlConstraints),
        listCollection('credit_accounts', baseConstraints),
        listCollection('credit_reports', baseConstraints),
      ]);
      setAnalyses([...anl].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));
      setAccounts(acc);
      setReports(rpt);
      if (isStaff) {
        const custs = await listCollection('customers').catch(() => []);
        setCustomers(custs);
      }
    } catch (e: any) {
      notify(e.message || 'Could not load analysis records', 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role, user?.customerId]);

  const custMap = new Map(customers.map((c) => [c.id, c]));

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const rep = reports.find((r) => r.id === accForm.creditReportId);
    if (!rep) {
      notify('Select an uploaded credit report.', 'error');
      return;
    }
    try {
      const id = cleanId('ACC');
      await createRecord('credit_accounts', id, {
        creditReportId: rep.id,
        customerId: rep.customerId,
        customerUid: clampStr(rep.customerUid || '', 128),
        partnerUid: clampStr(rep.partnerUid || '', 128),
        bankName: clampStr(accForm.bankName, 120),
        accountNumberMasked: clampStr(maskAcct(accForm.accountNumberMasked), 40),
        accountCategory: clampStr(accForm.accountCategory, 64),
        ownership: clampStr(accForm.ownership, 32),
        accountStatus: clampStr(accForm.accountStatus, 32),
        paymentStatus: clampStr(accForm.paymentStatus, 64),
        sanctionedAmount: Number(accForm.sanctionedAmount || 0),
        currentBalance: Number(accForm.currentBalance || 0),
        overdueAmount: Number(accForm.overdueAmount || 0),
        totalWrittenOff: Number(accForm.totalWrittenOff || 0),
        settledAmount: Number(accForm.settledAmount || 0),
        suitFiledStatus: clampStr(accForm.suitFiledStatus, 64),
        dpdHistory: clampStr(accForm.dpdHistory, 120),
        lastPaymentDate: clampStr(accForm.lastPaymentDate, 20),
        remarks: clampStr(accForm.remarks, 1000),
        createdByUid: user.uid,
        isDemo: false,
      });
      notify('Loan / Credit account captured.');
      setAccountModal(false);
      load();
    } catch (err: any) {
      notify(err.message || 'Save failed', 'error');
    }
  };

  const openEditAccount = (acc: any) => {
    setEditAccount(acc);
    setEditAccountForm({
      accountStatus: acc.accountStatus || 'Active',
      paymentStatus: acc.paymentStatus || 'Regular',
      currentBalance: String(acc.currentBalance ?? 0),
      overdueAmount: String(acc.overdueAmount ?? 0),
      remarks: acc.remarks || '',
    });
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAccount) return;
    try {
      await updateRecord('credit_accounts', editAccount.id, {
        accountStatus: clampStr(editAccountForm.accountStatus, 32),
        paymentStatus: clampStr(editAccountForm.paymentStatus, 64),
        currentBalance: Number(editAccountForm.currentBalance || 0),
        overdueAmount: Number(editAccountForm.overdueAmount || 0),
        remarks: clampStr(editAccountForm.remarks, 1000),
      });
      notify('Tradeline updated.');
      setEditAccount(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Could not update tradeline.', 'error');
    }
  };

  const handleUploadAnalysisPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const targetCust = custMap.get(pdfForm.customerId);
    if (!targetCust) {
      notify('Please select a customer.', 'error');
      return;
    }
    if (!pdfFile) {
      notify('Please select an Analysis Report PDF file.', 'error');
      return;
    }

    setPdfBusy(true);
    try {
      const up = await uploadFileToFirebaseStorage({
        folder: 'credit_reports',
        customerUidOrId: targetCust.ownerUid || targetCust.id,
        customerUid: targetCust.ownerUid || '',
        customerEmail: targetCust.email || '',
        partnerUid: targetCust.partnerUid || '',
        file: pdfFile,
      });

      const id = cleanId('ANL');
      const analysisCode = `MSI-ANL-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('report_analyses', id, {
        analysisCode,
        creditReportId: pdfForm.creditReportId || 'STANDALONE',
        customerId: targetCust.id,
        customerUid: clampStr(targetCust.ownerUid || '', 128),
        partnerUid: clampStr(targetCust.partnerUid || '', 128),
        analystUid: user.uid,
        reportTitle: clampStr(pdfForm.reportTitle || up.fileName, 160),
        reportDate: clampStr(pdfForm.reportDate, 20),
        fileName: clampStr(up.fileName, 200),
        storagePath: clampStr(up.storagePath, 400),
        summaryObservations: clampStr(
          pdfForm.summaryObservations || 'Detailed Credit Analysis PDF uploaded by MyscoreIndia Advisory Desk.',
          4000
        ),
        recommendations: clampStr(
          pdfForm.recommendations || 'Please download the attached Analysis Report PDF for complete bureau-wise action items.',
          4000
        ),
        totalAccountsReviewed: 0,
        totalErrorsIdentified: 0,
        allowCustomerDownload: Boolean(pdfForm.allowCustomerDownload),
        status: 'completed',
        errors: [],
        isDemo: false,
      });

      await appendAuditLog({
        action: 'UPLOAD_ANALYSIS_PDF',
        entityType: 'report_analyses',
        entityId: id,
        userRole: user.role,
        summary: `Uploaded Analysis PDF ${analysisCode} for ${targetCust.fullName}`,
      });

      if (targetCust.ownerUid && pdfForm.allowCustomerDownload) {
        await createNotification({
          userUid: targetCust.ownerUid,
          targetRole: 'customer',
          eventType: 'Analysis PDF Uploaded',
          title: `Analysis Report PDF Ready (${analysisCode})`,
          message: `${pdfForm.reportTitle || 'Your Credit Analysis Report PDF'} is ready for download in your Customer Portal.`,
        }).catch(() => {});
      }

      notify(`Analysis PDF ${analysisCode} uploaded and shared.`);
      setPdfUploadOpen(false);
      setPdfFile(null);
      setPdfForm({
        customerId: '',
        creditReportId: 'STANDALONE',
        reportTitle: 'Comprehensive 4-Bureau Credit Analysis Report',
        reportDate: new Date().toISOString().slice(0, 10),
        summaryObservations: '',
        recommendations: '',
        allowCustomerDownload: true,
      });
      load();
    } catch (err: any) {
      notify(err.message || 'Analysis PDF upload failed', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleSaveAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const rep =
      anlForm.creditReportId && anlForm.creditReportId !== 'STANDALONE'
        ? reports.find((r) => r.id === anlForm.creditReportId)
        : null;
    const targetCust = rep ? custMap.get(rep.customerId) : custMap.get(anlForm.customerId);
    if (!targetCust && !rep) {
      notify('Select a Customer or an uploaded Credit Report.', 'error');
      return;
    }

    const resolvedCustomerId = rep?.customerId || targetCust.id;
    const resolvedCustomerUid = rep?.customerUid ?? targetCust?.ownerUid ?? '';
    const resolvedPartnerUid = rep?.partnerUid ?? targetCust?.partnerUid ?? '';

    try {
      let fileName = '';
      let storagePath = '';
      if (analysisFile) {
        const up = await uploadFileToFirebaseStorage({
          folder: 'credit_reports',
          customerUidOrId: resolvedCustomerUid || resolvedCustomerId,
          customerUid: resolvedCustomerUid,
          customerEmail: targetCust?.email || '',
          partnerUid: resolvedPartnerUid,
          file: analysisFile,
        });
        fileName = up.fileName;
        storagePath = up.storagePath;
      }

      const validErrors = errorsList
        .filter((item) => item.description.trim().length > 0)
        .map((item) => ({
          issueCategory: clampStr(item.issueCategory, 80),
          severity: clampStr(item.severity, 24),
          description: clampStr(item.description, 800),
          supportingEvidence: clampStr(item.supportingEvidence, 400),
          correctionRecommendation: clampStr(item.correctionRecommendation, 500),
        }));

      const id = cleanId('ANL');
      const analysisCode = `MSI-ANL-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('report_analyses', id, {
        analysisCode,
        creditReportId: rep ? rep.id : 'STANDALONE',
        customerId: resolvedCustomerId,
        customerUid: clampStr(resolvedCustomerUid, 128),
        partnerUid: clampStr(resolvedPartnerUid, 128),
        analystUid: user.uid,
        reportTitle: clampStr(anlForm.reportTitle || (rep ? `${rep.bureauName} Analysis` : 'Credit Analysis Report'), 160),
        reportDate: clampStr(anlForm.reportDate, 20),
        fileName: clampStr(fileName, 200),
        storagePath: clampStr(storagePath, 400),
        summaryObservations: clampStr(anlForm.summaryObservations, 4000),
        recommendations: clampStr(anlForm.recommendations, 4000),
        totalAccountsReviewed: Number(anlForm.totalAccountsReviewed || 0),
        totalErrorsIdentified: validErrors.length,
        allowCustomerDownload: Boolean(anlForm.allowCustomerDownload),
        status: 'completed',
        errors: validErrors,
        isDemo: false,
      });

      if (resolvedCustomerUid && anlForm.allowCustomerDownload) {
        await createNotification({
          userUid: resolvedCustomerUid,
          targetRole: 'customer',
          eventType: 'Report Analysis Completed',
          title: `Credit Report Analysis Ready (${analysisCode})`,
          message: 'Your advisor has published your credit report analysis and PDF.',
        }).catch(() => {});
      }

      notify(`Analysis ${analysisCode} published.`);
      setAnalysisModal(false);
      setAnalysisFile(null);
      setErrorsList([emptyDraftError()]);
      load();
    } catch (err: any) {
      notify(err.message || 'Save failed', 'error');
    }
  };

  const downloadUploadedAnalysisPdf = async (a: any) => {
    try {
      if (!a.storagePath) {
        exportAnalysisReportPDF(a);
        return;
      }
      await triggerStorageFileDownload(a.storagePath, a.fileName || `${a.analysisCode}_Analysis.pdf`);
    } catch (e: any) {
      notify(e.message || 'Unable to download analysis PDF.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {!accountsOnly && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Credit Report Analysis &amp; Uploaded PDFs
              </h2>
              <p className="text-xs text-slate-500">
                Upload analysis report PDFs, document tradeline discrepancies, and share downloads with customers
              </p>
            </div>
            {(user?.role === 'admin' || user?.role === 'employee') && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setAccountModal(true)}>
                  <Plus className="w-4 h-4" /> Capture Loan Account
                </Button>
                <Button variant="emerald" onClick={() => setPdfUploadOpen(true)}>
                  <UploadCloud className="w-4 h-4" /> Upload Analysis PDF
                </Button>
                <Button onClick={() => setAnalysisModal(true)}>
                  <Plus className="w-4 h-4" /> New Analysis Report
                </Button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4">
            {analyses.map((a) => (
              <Card key={a.id} accent="teal">
                <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <CardTitle>
                      {a.reportTitle || a.analysisCode} · {custMap.get(a.customerId)?.fullName || a.analysisCode}
                    </CardTitle>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Code: <span className="font-mono">{a.analysisCode}</span> ·
                      {a.reportDate ? ` Date: ${formatDate(a.reportDate)} ·` : ''}{' '}
                      Accounts Reviewed: <span className="font-mono">{a.totalAccountsReviewed}</span> ·
                      Errors: <span className="font-mono">{a.totalErrorsIdentified}</span> ·{' '}
                      <StatusText status={a.status} />
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {a.storagePath && (
                      <Button
                        size="sm"
                        variant="emerald"
                        onClick={() => downloadUploadedAnalysisPdf(a)}
                      >
                        <Download className="w-3.5 h-3.5" /> Download Analysis PDF
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => exportAnalysisReportPDF(a)}
                    >
                      <FileText className="w-3.5 h-3.5" /> Export Summary PDF
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-1">Analyst Observations</p>
                    <p className="text-slate-800 whitespace-pre-line text-xs leading-relaxed">
                      {a.summaryObservations}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-1">Correction Recommendations</p>
                    <p className="text-slate-800 whitespace-pre-line text-xs leading-relaxed">
                      {a.recommendations}
                    </p>
                  </div>
                  {a.errors?.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="text-xs font-semibold text-slate-600 mb-2">
                        Identified Reporting Discrepancies ({a.errors.length})
                      </p>
                      <div className="space-y-2">
                        {a.errors.map((err: any, idx: number) => (
                          <div key={idx} className="bg-slate-50 border border-slate-200 rounded p-3 text-xs">
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-semibold text-slate-900">
                                {idx + 1}. {err.issueCategory}
                              </span>
                              <StatusText status={err.severity} />
                            </div>
                            <p className="text-slate-700">{err.description}</p>
                            {err.supportingEvidence && (
                              <p className="text-slate-500 mt-0.5">
                                Evidence: {err.supportingEvidence}
                              </p>
                            )}
                            <p className="text-blue-900 mt-1 font-medium">
                              Action: {err.correctionRecommendation}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
            {analyses.length === 0 && (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500">
                  No manual report analyses published yet.
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Captured Loan / Credit Accounts Table */}
      <Card accent="indigo">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Captured Loan &amp; Credit Card Accounts</CardTitle>
          <span className="text-xs text-slate-500 font-mono">{accounts.length} tradelines</span>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Bank / NBFC</Th>
                <Th>Account No.</Th>
                <Th>Category</Th>
                <Th>Sanctioned</Th>
                <Th>Current Bal.</Th>
                <Th>Overdue</Th>
                <Th>Written-Off / Settled</Th>
                <Th>DPD / Status</Th>
                {(user?.role === 'admin' || user?.role === 'employee') && (
                  <Th className="text-right">Action</Th>
                )}
              </tr>
            </thead>
            <tbody>
              {accounts.map((acc) => (
                <tr key={acc.id}>
                  <Td className="font-medium text-slate-900">{acc.bankName}</Td>
                  <Td className="font-mono text-xs">{acc.accountNumberMasked}</Td>
                  <Td className="text-xs">{acc.accountCategory} ({acc.ownership})</Td>
                  <Td className="font-mono tabular-nums text-xs">{formatINR(acc.sanctionedAmount)}</Td>
                  <Td className="font-mono tabular-nums text-xs">{formatINR(acc.currentBalance)}</Td>
                  <Td className="font-mono tabular-nums text-xs text-red-700">{formatINR(acc.overdueAmount)}</Td>
                  <Td className="font-mono tabular-nums text-xs">
                    WO: {formatINR(acc.totalWrittenOff)} · Set: {formatINR(acc.settledAmount)}
                  </Td>
                  <Td className="text-xs">
                    <StatusText status={acc.paymentStatus} /> · <span className="font-mono">{acc.dpdHistory || '—'}</span>
                  </Td>
                  {(user?.role === 'admin' || user?.role === 'employee') && (
                    <Td className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => openEditAccount(acc)}>
                        <Edit3 className="w-3.5 h-3.5" /> Update
                      </Button>
                    </Td>
                  )}
                </tr>
              ))}
              {accounts.length === 0 && (
                <tr>
                  <Td colSpan={9 as any} className="text-center py-8 text-xs text-slate-500">
                    No tradeline accounts captured yet.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* Capture Account Modal */}
      <Dialog open={accountModal} onClose={() => setAccountModal(false)} title="Capture Tradeline Account from Report" maxWidth="max-w-3xl">
        <form onSubmit={handleSaveAccount} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Credit Report *</Label>
              <Select required value={accForm.creditReportId} onChange={(e) => setAccForm({ ...accForm, creditReportId: e.target.value })}>
                <option value="">Select Report...</option>
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>{r.reportCode} · {r.bureauName}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Bank / NBFC Name *</Label>
              <Input required value={accForm.bankName} onChange={(e) => setAccForm({ ...accForm, bankName: e.target.value })} />
            </div>
            <div>
              <Label>Account Number (auto-masked) *</Label>
              <Input required placeholder="Last 4 or full digits" value={accForm.accountNumberMasked} onChange={(e) => setAccForm({ ...accForm, accountNumberMasked: e.target.value })} />
            </div>
            <div>
              <Label>Account Category</Label>
              <Select value={accForm.accountCategory} onChange={(e) => setAccForm({ ...accForm, accountCategory: e.target.value })}>
                {ACCOUNT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <Label>Ownership</Label>
              <Select value={accForm.ownership} onChange={(e) => setAccForm({ ...accForm, ownership: e.target.value })}>
                <option value="Individual">Individual</option>
                <option value="Joint">Joint</option>
                <option value="Guarantor">Guarantor</option>
              </Select>
            </div>
            <div>
              <Label>Account Status</Label>
              <Select value={accForm.accountStatus} onChange={(e) => setAccForm({ ...accForm, accountStatus: e.target.value })}>
                <option value="Active">Active</option>
                <option value="Closed">Closed</option>
                <option value="Written-off">Written-off</option>
                <option value="Settled">Settled</option>
              </Select>
            </div>
            <div><Label>Sanctioned Amount</Label><Input type="number" value={accForm.sanctionedAmount} onChange={(e) => setAccForm({ ...accForm, sanctionedAmount: e.target.value })} /></div>
            <div><Label>Current Balance</Label><Input type="number" value={accForm.currentBalance} onChange={(e) => setAccForm({ ...accForm, currentBalance: e.target.value })} /></div>
            <div><Label>Overdue Amount</Label><Input type="number" value={accForm.overdueAmount} onChange={(e) => setAccForm({ ...accForm, overdueAmount: e.target.value })} /></div>
            <div><Label>Payment Status</Label><Input value={accForm.paymentStatus} onChange={(e) => setAccForm({ ...accForm, paymentStatus: e.target.value })} /></div>
            <div><Label>Total Written-Off Amt</Label><Input type="number" value={accForm.totalWrittenOff} onChange={(e) => setAccForm({ ...accForm, totalWrittenOff: e.target.value })} /></div>
            <div><Label>Settled Amount</Label><Input type="number" value={accForm.settledAmount} onChange={(e) => setAccForm({ ...accForm, settledAmount: e.target.value })} /></div>
            <div><Label>Suit Filed Status</Label><Input value={accForm.suitFiledStatus} onChange={(e) => setAccForm({ ...accForm, suitFiledStatus: e.target.value })} /></div>
            <div><Label>DPD History</Label><Input value={accForm.dpdHistory} onChange={(e) => setAccForm({ ...accForm, dpdHistory: e.target.value })} /></div>
            <div><Label>Last Payment Date</Label><Input type="date" value={accForm.lastPaymentDate} onChange={(e) => setAccForm({ ...accForm, lastPaymentDate: e.target.value })} /></div>
          </div>
          <div><Label>Analyst Remarks</Label><Input value={accForm.remarks} onChange={(e) => setAccForm({ ...accForm, remarks: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAccountModal(false)}>Cancel</Button>
            <Button type="submit">Save Loan Account</Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Tradeline Modal */}
      <Dialog
        open={Boolean(editAccount)}
        onClose={() => setEditAccount(null)}
        title={editAccount ? `Update Tradeline · ${editAccount.bankName} (${editAccount.accountNumberMasked})` : 'Update Tradeline'}
      >
        <form onSubmit={handleUpdateAccount} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Account Status</Label>
              <Select
                value={editAccountForm.accountStatus}
                onChange={(e) => setEditAccountForm({ ...editAccountForm, accountStatus: e.target.value })}
              >
                <option value="Active">Active</option>
                <option value="Closed">Closed</option>
                <option value="Written-off">Written-off</option>
                <option value="Settled">Settled</option>
              </Select>
            </div>
            <div>
              <Label>Payment Status</Label>
              <Input
                value={editAccountForm.paymentStatus}
                onChange={(e) => setEditAccountForm({ ...editAccountForm, paymentStatus: e.target.value })}
              />
            </div>
            <div>
              <Label>Current Balance</Label>
              <Input
                type="number"
                value={editAccountForm.currentBalance}
                onChange={(e) => setEditAccountForm({ ...editAccountForm, currentBalance: e.target.value })}
              />
            </div>
            <div>
              <Label>Overdue Amount</Label>
              <Input
                type="number"
                value={editAccountForm.overdueAmount}
                onChange={(e) => setEditAccountForm({ ...editAccountForm, overdueAmount: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Remarks</Label>
            <Input
              value={editAccountForm.remarks}
              onChange={(e) => setEditAccountForm({ ...editAccountForm, remarks: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditAccount(null)}>Cancel</Button>
            <Button type="submit">Update Tradeline</Button>
          </div>
        </form>
      </Dialog>

      {/* Upload Analysis Report PDF Modal */}
      <Dialog
        open={pdfUploadOpen}
        onClose={() => setPdfUploadOpen(false)}
        title="Upload Analysis Report PDF"
        subtitle="Upload an official Analysis Report PDF so the Customer can download it directly from their portal."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleUploadAnalysisPdf} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Customer *</Label>
              <Select
                required
                value={pdfForm.customerId}
                onChange={(e) => setPdfForm({ ...pdfForm, customerId: e.target.value, creditReportId: 'STANDALONE' })}
              >
                <option value="">Select Customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Report Date *</Label>
              <Input
                type="date"
                required
                value={pdfForm.reportDate}
                onChange={(e) => setPdfForm({ ...pdfForm, reportDate: e.target.value })}
              />
            </div>
          </div>

          <div>
            <Label>Linked Bureau Report (Optional)</Label>
            <Select
              value={pdfForm.creditReportId}
              onChange={(e) => setPdfForm({ ...pdfForm, creditReportId: e.target.value })}
            >
              <option value="STANDALONE">Standalone / All 4 Bureaus Combined Analysis</option>
              {reports
                .filter((r) => !pdfForm.customerId || r.customerId === pdfForm.customerId)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.reportCode} · {r.bureauName} ({r.reportDate})
                  </option>
                ))}
            </Select>
          </div>

          <div>
            <Label>Analysis Report Title *</Label>
            <Input
              required
              value={pdfForm.reportTitle}
              onChange={(e) => setPdfForm({ ...pdfForm, reportTitle: e.target.value })}
            />
          </div>

          <div>
            <Label>Analysis Report PDF File *</Label>
            <Input
              required
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
            />
          </div>

          <div>
            <Label>Brief Summary Note (Optional)</Label>
            <Textarea
              className="min-h-[64px]"
              placeholder="Key findings or summary for the customer..."
              value={pdfForm.summaryObservations}
              onChange={(e) => setPdfForm({ ...pdfForm, summaryObservations: e.target.value })}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
            <input
              type="checkbox"
              checked={pdfForm.allowCustomerDownload}
              onChange={(e) => setPdfForm({ ...pdfForm, allowCustomerDownload: e.target.checked })}
              className="accent-emerald-700"
            />
            <span>Allow Customer to download this Analysis PDF in Customer Portal</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPdfUploadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={pdfBusy}>
              {pdfBusy ? 'Uploading PDF...' : 'Upload Analysis PDF'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Multi-Error New Analysis Modal */}
      <Dialog open={analysisModal} onClose={() => setAnalysisModal(false)} title="Create Manual Report Analysis" maxWidth="max-w-3xl">
        <form onSubmit={handleSaveAnalysis} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Customer *</Label>
              <Select
                required
                value={anlForm.customerId}
                onChange={(e) =>
                  setAnlForm({ ...anlForm, customerId: e.target.value, creditReportId: 'STANDALONE' })
                }
              >
                <option value="">Select Customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Uploaded Credit Report (Optional)</Label>
              <Select
                value={anlForm.creditReportId}
                onChange={(e) => setAnlForm({ ...anlForm, creditReportId: e.target.value })}
              >
                <option value="STANDALONE">Standalone / Combined Analysis</option>
                {reports
                  .filter((r) => !anlForm.customerId || r.customerId === anlForm.customerId)
                  .map((r) => (
                    <option key={r.id} value={r.id}>{r.reportCode} · {r.bureauName}</option>
                  ))}
              </Select>
            </div>
            <div>
              <Label>Report Title</Label>
              <Input
                placeholder="e.g. CIBIL & 4-Bureau Audit"
                value={anlForm.reportTitle}
                onChange={(e) => setAnlForm({ ...anlForm, reportTitle: e.target.value })}
              />
            </div>
            <div>
              <Label>Accounts Reviewed</Label>
              <Input type="number" min={0} value={anlForm.totalAccountsReviewed} onChange={(e) => setAnlForm({ ...anlForm, totalAccountsReviewed: Number(e.target.value) })} />
            </div>
          </div>
          <div>
            <Label>Attach Analysis PDF (Optional)</Label>
            <Input
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setAnalysisFile(e.target.files?.[0] || null)}
            />
          </div>
          <div>
            <Label>Analyst Summary Observations *</Label>
            <Textarea required value={anlForm.summaryObservations} onChange={(e) => setAnlForm({ ...anlForm, summaryObservations: e.target.value })} />
          </div>
          <div>
            <Label>Correction Recommendations *</Label>
            <Textarea required value={anlForm.recommendations} onChange={(e) => setAnlForm({ ...anlForm, recommendations: e.target.value })} />
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-800">
                Identified Reporting Discrepancies ({errorsList.length})
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setErrorsList((prev) => [...prev, emptyDraftError()])}
              >
                <Plus className="w-3.5 h-3.5" /> Add Another Discrepancy
              </Button>
            </div>

            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {errorsList.map((errItem, idx) => (
                <div key={idx} className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">Discrepancy #{idx + 1}</span>
                    {errorsList.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setErrorsList((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-xs text-rose-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <Label>Issue Category</Label>
                      <Select
                        value={errItem.issueCategory}
                        onChange={(e) =>
                          setErrorsList((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, issueCategory: e.target.value } : it
                            )
                          )
                        }
                      >
                        {ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label>Severity</Label>
                      <Select
                        value={errItem.severity}
                        onChange={(e) =>
                          setErrorsList((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, severity: e.target.value } : it
                            )
                          )
                        }
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label>Error Description</Label>
                    <Input
                      placeholder="Describe mismatch observed on bureau PDF..."
                      value={errItem.description}
                      onChange={(e) =>
                        setErrorsList((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, description: e.target.value } : it
                          )
                        )
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <Label>Supporting Evidence</Label>
                      <Input
                        placeholder="e.g. Bank NOC / Closure Letter"
                        value={errItem.supportingEvidence}
                        onChange={(e) =>
                          setErrorsList((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, supportingEvidence: e.target.value } : it
                            )
                          )
                        }
                      />
                    </div>
                    <div>
                      <Label>Specific Correction Action</Label>
                      <Input
                        placeholder="e.g. Escalate NOC update to Lender Nodal"
                        value={errItem.correctionRecommendation}
                        onChange={(e) =>
                          setErrorsList((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, correctionRecommendation: e.target.value } : it
                            )
                          )
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
            <input
              type="checkbox"
              checked={anlForm.allowCustomerDownload}
              onChange={(e) =>
                setAnlForm({ ...anlForm, allowCustomerDownload: e.target.checked })
              }
              className="accent-blue-800"
            />
            <span>Share completed analysis report &amp; PDF with Customer Portal</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAnalysisModal(false)}>Cancel</Button>
            <Button type="submit">Publish Analysis</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
