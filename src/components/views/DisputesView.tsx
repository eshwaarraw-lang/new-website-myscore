import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Edit3, Eye, FileDown, Plus, Search, ShieldCheck } from 'lucide-react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { where } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  appendAuditLog,
  clampStr,
  cleanId,
  createNotification,
  createRecord,
  listCollection,
  secureServerPost,
  tsToIso,
  updateRecord,
} from '../../lib/crmStore.ts';
import { exportDisputeLetterDOCX, exportDisputeLetterPDF } from '../../lib/exporters.ts';
import { formatDate } from '../../lib/utils.ts';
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

const DISPUTE_STATUSES = [
  'Draft',
  'Pending Approval',
  'Approved',
  'Ready for Submission',
  'Submitted by Customer / Authorized Representative',
  'Under Review',
  'Response Received',
  'Resolved',
  'Rejected',
  'Reopen Required',
];

const BUREAUS = ['TransUnion CIBIL', 'Experian', 'Equifax', 'CRIF High Mark'] as const;

const BUREAU_DISPUTE_STATUSES = [
  'Not Started',
  'Documents Collected',
  'Dispute Prepared',
  'Submitted to Bureau',
  'Under Investigation',
  'Bank Clarification Pending',
  'Correction Approved',
  'Resolved / Updated',
  'Rejected / Re-dispute Needed',
] as const;

type BureauEntryForm = {
  include: boolean;
  disputeStatus: string;
  referenceNumber: string;
  remarks: string;
};

function makeDefaultBureauEntries(): Record<(typeof BUREAUS)[number], BureauEntryForm> {
  return {
    'TransUnion CIBIL': { include: true, disputeStatus: 'Submitted to Bureau', referenceNumber: '', remarks: '' },
    Experian: { include: true, disputeStatus: 'Submitted to Bureau', referenceNumber: '', remarks: '' },
    Equifax: { include: true, disputeStatus: 'Submitted to Bureau', referenceNumber: '', remarks: '' },
    'CRIF High Mark': { include: true, disputeStatus: 'Submitted to Bureau', referenceNumber: '', remarks: '' },
  };
}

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

const PIE_COLORS = ['#0F2557', '#10B981', '#F59E0B', '#E11D48'];

function maskLoan(val: string): string {
  const clean = val.replace(/\s+/g, '');
  if (clean.length <= 4) return `XXXX${clean}`;
  return `XXXX${clean.slice(-4)}`;
}

function getRangeCutoffMs(range: '1D' | '1W' | '1M' | '1Y'): number {
  const dayMs = 24 * 60 * 60 * 1000;
  if (range === '1D') return Date.now() - dayMs;
  if (range === '1W') return Date.now() - 7 * dayMs;
  if (range === '1M') return Date.now() - 30 * dayMs;
  return Date.now() - 365 * dayMs;
}

export function DisputesView() {
  const { user, notify } = useAuth();
  const [disputes, setDisputes] = useState<any[]>([]);
  const [bureauUpdates, setBureauUpdates] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dailyFilterCustomer, setDailyFilterCustomer] = useState('all');
  const [dailyFilterBureau, setDailyFilterBureau] = useState('all');
  const [dailyFilterDate, setDailyFilterDate] = useState('');
  const [chartRange, setChartRange] = useState<'1D' | '1W' | '1M' | '1Y'>('1M');
  const [createOpen, setCreateOpen] = useState(false);
  const [dailyBureauOpen, setDailyBureauOpen] = useState(false);
  const [editBureauRow, setEditBureauRow] = useState<any>(null);
  const [editDispute, setEditDispute] = useState<any>(null);
  const [viewDispute, setViewDispute] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [dailyBusy, setDailyBusy] = useState(false);

  const [dailyForm, setDailyForm] = useState<{
    customerId: string;
    statusDate: string;
    entries: Record<(typeof BUREAUS)[number], BureauEntryForm>;
  }>({
    customerId: '',
    statusDate: new Date().toISOString().slice(0, 10),
    entries: makeDefaultBureauEntries(),
  });

  const [editBureauForm, setEditBureauForm] = useState({
    statusDate: '',
    disputeStatus: 'Under Investigation',
    referenceNumber: '',
    remarks: '',
  });

  const [form, setForm] = useState({
    customerId: '',
    bureauName: 'TransUnion CIBIL',
    bankName: '',
    loanAccountMasked: '',
    disputeCategory: 'NOC Not Updated',
    existingReportStatus: '',
    expectedCorrection: '',
    disputeLetterContent: '',
  });

  const [updateForm, setUpdateForm] = useState({
    status: 'Draft',
    disputeLetterContent: '',
    submissionConfirmed: false,
    submissionDate: '',
    submittedByRole: 'Authorized Representative',
    referenceNumber: '',
    responseDate: '',
    resolutionRemarks: '',
  });

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const constraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('customerId', '==', user.customerId || user.uid)];

      const [d, bUpdates] = await Promise.all([
        listCollection('disputes', constraints),
        listCollection('bureau_dispute_updates', constraints).catch(() => []),
      ]);
      setDisputes([...d].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));
      setBureauUpdates(
        [...bUpdates].sort((a, b) => {
          const dateCmp = String(b.statusDate || '').localeCompare(String(a.statusDate || ''));
          if (dateCmp !== 0) return dateCmp;
          return tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt));
        })
      );

      if (isStaff) {
        const c = await listCollection('customers').catch(() => []);
        setCustomers(c);
      } else if (user.role === 'partner') {
        const c = await listCollection('customers', [where('partnerUid', '==', user.uid)]).catch(() => []);
        setCustomers(c);
      }
    } catch (e: any) {
      notify(e.message || 'Could not load disputes', 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role, user?.customerId]);

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const filteredBureauUpdates = useMemo(() => {
    return bureauUpdates.filter((u) => {
      if (dailyFilterCustomer !== 'all' && u.customerId !== dailyFilterCustomer) return false;
      if (dailyFilterBureau !== 'all' && u.bureauName !== dailyFilterBureau) return false;
      if (dailyFilterDate && u.statusDate !== dailyFilterDate) return false;
      return true;
    });
  }, [bureauUpdates, dailyFilterCustomer, dailyFilterBureau, dailyFilterDate]);

  const latestByBureau = useMemo(() => {
    const scope =
      dailyFilterCustomer !== 'all'
        ? bureauUpdates.filter((u) => u.customerId === dailyFilterCustomer)
        : bureauUpdates;
    return BUREAUS.map((b) => ({
      bureau: b,
      latest: scope.find((u) => u.bureauName === b) || null,
    }));
  }, [bureauUpdates, dailyFilterCustomer]);

  const caseAnalytics = useMemo(() => {
    const total = disputes.length;
    const resolved = disputes.filter((d) => d.status === 'Resolved').length;
    const submitted = disputes.filter((d) => d.submissionConfirmed).length;
    const pendingAction = disputes.filter((d) =>
      ['Draft', 'Pending Approval', 'Reopen Required'].includes(d.status)
    ).length;

    const bureauCounts = new Map<string, number>();
    disputes.forEach((d) => {
      bureauCounts.set(d.bureauName || 'Other', (bureauCounts.get(d.bureauName || 'Other') || 0) + 1);
    });
    const bureauPie = Array.from(bureauCounts.entries()).map(([name, value]) => ({ name, value }));

    const cutoffMs = getRangeCutoffMs(chartRange);
    const rangedDisputes = disputes.filter((d) => {
      const rawDate = tsToIso(d.createdAt) || d.submissionDate;
      if (!rawDate) return true;
      const ms = new Date(rawDate).getTime();
      return Number.isNaN(ms) || ms >= cutoffMs;
    });

    const categoryCounts = new Map<string, { category: string; opened: number; resolved: number }>();
    rangedDisputes.forEach((d) => {
      const cat = (d.disputeCategory || 'Other').slice(0, 16);
      const cur = categoryCounts.get(cat) || { category: cat, opened: 0, resolved: 0 };
      cur.opened += 1;
      if (d.status === 'Resolved') cur.resolved += 1;
      categoryCounts.set(cat, cur);
    });
    const categoryBars = Array.from(categoryCounts.values()).slice(0, 8);

    return {
      total,
      resolved,
      submitted,
      pendingAction,
      bureauPie,
      categoryBars,
      rangedCount: rangedDisputes.length,
    };
  }, [disputes, chartRange]);

  const filteredDisputes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return disputes.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      const custName = custMap.get(d.customerId)?.fullName || '';
      return (
        (d.disputeCode || '').toLowerCase().includes(q) ||
        (d.bankName || '').toLowerCase().includes(q) ||
        (d.bureauName || '').toLowerCase().includes(q) ||
        (d.referenceNumber || '').toLowerCase().includes(q) ||
        custName.toLowerCase().includes(q)
      );
    });
  }, [disputes, search, statusFilter, custMap]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const cust = custMap.get(form.customerId);
    if (!cust) {
      notify('Please select a customer.', 'error');
      return;
    }

    setBusy(true);
    try {
      const maskedLoan = maskLoan(form.loanAccountMasked);
      let letter = form.disputeLetterContent.trim();
      if (!letter) {
        const res = await secureServerPost<{ letter: string }>('/api/secure/generate-dispute-letter', {
          customerName: cust.fullName,
          customerCode: cust.customerCode,
          panMasked: cust.panMasked || '',
          bureauName: form.bureauName,
          bankName: form.bankName,
          loanAccountMasked: maskedLoan,
          disputeCategory: form.disputeCategory,
          existingReportStatus: form.existingReportStatus,
          expectedCorrection: form.expectedCorrection,
        });
        letter = res.letter;
      }

      const id = cleanId('DSP');
      const disputeCode = `MSI-DSP-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('disputes', id, {
        disputeCode,
        customerId: cust.id,
        customerUid: clampStr(cust.ownerUid || '', 128),
        partnerUid: clampStr(cust.partnerUid || '', 128),
        bureauName: clampStr(form.bureauName, 40),
        bankName: clampStr(form.bankName, 120),
        loanAccountMasked: clampStr(maskedLoan, 40),
        disputeCategory: clampStr(form.disputeCategory, 80),
        existingReportStatus: clampStr(form.existingReportStatus, 200),
        expectedCorrection: clampStr(form.expectedCorrection, 500),
        disputeLetterContent: clampStr(letter, 12000),
        status: 'Draft',
        submissionConfirmed: false,
        submissionDate: '',
        submittedByRole: 'Authorized Representative',
        referenceNumber: '',
        responseDate: '',
        resolutionRemarks: '',
        createdByUid: user.uid,
        isDemo: false,
      });

      await appendAuditLog({
        action: 'CREATE_DISPUTE',
        entityType: 'disputes',
        entityId: id,
        userRole: user.role,
        summary: `Drafted ${disputeCode} (${form.bureauName} / ${form.bankName})`,
      });

      notify(`Dispute ${disputeCode} drafted with editable letter.`);
      setCreateOpen(false);
      setForm({
        customerId: '',
        bureauName: 'TransUnion CIBIL',
        bankName: '',
        loanAccountMasked: '',
        disputeCategory: 'NOC Not Updated',
        existingReportStatus: '',
        expectedCorrection: '',
        disputeLetterContent: '',
      });
      load();
    } catch (err: any) {
      notify(err.message || 'Could not draft dispute.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openManageModal = (d: any) => {
    setEditDispute(d);
    setUpdateForm({
      status: d.status,
      disputeLetterContent: d.disputeLetterContent || '',
      submissionConfirmed: Boolean(d.submissionConfirmed),
      submissionDate: d.submissionDate || '',
      submittedByRole: d.submittedByRole || 'Authorized Representative',
      referenceNumber: d.referenceNumber || '',
      responseDate: d.responseDate || '',
      resolutionRemarks: d.resolutionRemarks || '',
    });
  };

  const handleUpdateDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDispute) return;
    if (updateForm.submissionConfirmed && (!updateForm.submissionDate || !updateForm.referenceNumber)) {
      notify('Submission Date and Reference Number are required to confirm submission.', 'error');
      return;
    }

    try {
      await updateRecord('disputes', editDispute.id, {
        status: clampStr(updateForm.status, 64),
        disputeLetterContent: clampStr(updateForm.disputeLetterContent, 12000),
        submissionConfirmed: Boolean(updateForm.submissionConfirmed),
        submissionDate: clampStr(updateForm.submissionDate, 20),
        submittedByRole: clampStr(updateForm.submittedByRole, 64),
        referenceNumber: clampStr(updateForm.referenceNumber, 80),
        responseDate: clampStr(updateForm.responseDate, 20),
        resolutionRemarks: clampStr(updateForm.resolutionRemarks, 2000),
      });

      if (editDispute.customerUid) {
        await createNotification({
          userUid: editDispute.customerUid,
          targetRole: 'customer',
          eventType: 'Dispute Status Updated',
          title: `Dispute ${editDispute.disputeCode}: ${updateForm.status}`,
          message: updateForm.referenceNumber
            ? `Status updated to ${updateForm.status} (Ref: ${updateForm.referenceNumber}).`
            : `Your dispute workflow status changed to ${updateForm.status}.`,
        }).catch(() => {});
      }

      notify('Dispute workflow updated.');
      setEditDispute(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Update failed.', 'error');
    }
  };

  const handleCreateDailyBureauUpdates = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const cust = custMap.get(dailyForm.customerId);
    if (!cust) {
      notify('Please select a customer.', 'error');
      return;
    }
    const selected = BUREAUS.filter((b) => dailyForm.entries[b].include);
    if (selected.length === 0) {
      notify('Select at least one credit bureau to update.', 'error');
      return;
    }

    setDailyBusy(true);
    try {
      const createdBureaus: string[] = [];
      for (const bureauName of selected) {
        const entry = dailyForm.entries[bureauName];
        const id = cleanId('BDU');
        const updateCode = `MSI-BDU-${Math.floor(10000 + Math.random() * 89999)}`;
        const remarkText =
          entry.remarks.trim() ||
          `${bureauName} dispute status updated to ${entry.disputeStatus} on ${dailyForm.statusDate}.`;

        await createRecord('bureau_dispute_updates', id, {
          updateCode,
          customerId: cust.id,
          customerUid: clampStr(cust.ownerUid || '', 128),
          customerName: clampStr(cust.fullName || '', 120),
          partnerUid: clampStr(cust.partnerUid || '', 128),
          bureauName,
          statusDate: clampStr(dailyForm.statusDate, 20),
          disputeStatus: clampStr(entry.disputeStatus, 64),
          referenceNumber: clampStr(entry.referenceNumber, 80),
          remarks: clampStr(remarkText, 2000),
          updatedByUid: user.uid,
          updatedByName: clampStr(user.fullName || user.email || 'Admin', 120),
          isDemo: false,
        });
        createdBureaus.push(`${bureauName}: ${entry.disputeStatus}`);
      }

      await appendAuditLog({
        action: 'UPDATE_4_BUREAU_DAILY_STATUS',
        entityType: 'bureau_dispute_updates',
        entityId: cust.id,
        userRole: user.role,
        summary: `Logged ${dailyForm.statusDate} status for ${cust.fullName}: ${createdBureaus.join(', ')}`,
      });

      if (cust.ownerUid) {
        await createNotification({
          userUid: cust.ownerUid,
          targetRole: 'customer',
          eventType: '4-Bureau Daily Dispute Update',
          title: `Credit Bureau Status Updated (${dailyForm.statusDate})`,
          message: `${createdBureaus.join(' | ')}`,
        }).catch(() => {});
      }
      if (cust.partnerUid) {
        await createNotification({
          userUid: cust.partnerUid,
          targetRole: 'partner',
          eventType: '4-Bureau Daily Dispute Update',
          title: `Client ${cust.fullName} — 4-Bureau Status (${dailyForm.statusDate})`,
          message: `${createdBureaus.join(' | ')}`,
        }).catch(() => {});
      }

      notify(`Saved ${selected.length} bureau status update(s) for ${cust.fullName}.`);
      setDailyBureauOpen(false);
      setDailyForm({
        customerId: '',
        statusDate: new Date().toISOString().slice(0, 10),
        entries: makeDefaultBureauEntries(),
      });
      load();
    } catch (err: any) {
      notify(err.message || 'Could not save daily 4-bureau status.', 'error');
    } finally {
      setDailyBusy(false);
    }
  };

  const openEditBureauModal = (row: any) => {
    setEditBureauRow(row);
    setEditBureauForm({
      statusDate: row.statusDate || new Date().toISOString().slice(0, 10),
      disputeStatus: row.disputeStatus || 'Under Investigation',
      referenceNumber: row.referenceNumber || '',
      remarks: row.remarks || '',
    });
  };

  const handleSaveEditBureauRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBureauRow || !user?.uid) return;
    try {
      await updateRecord('bureau_dispute_updates', editBureauRow.id, {
        statusDate: clampStr(editBureauForm.statusDate, 20),
        disputeStatus: clampStr(editBureauForm.disputeStatus, 64),
        referenceNumber: clampStr(editBureauForm.referenceNumber, 80),
        remarks: clampStr(
          editBureauForm.remarks.trim() ||
            `${editBureauRow.bureauName} status updated to ${editBureauForm.disputeStatus}.`,
          2000
        ),
        updatedByUid: user.uid,
        updatedByName: clampStr(user.fullName || user.email || 'Admin', 120),
      });
      notify(`${editBureauRow.bureauName} status entry updated.`);
      setEditBureauRow(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Could not update bureau entry.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Case Management &amp; 4-Bureau Dispute Tracker
          </h2>
          <p className="text-xs text-slate-500">
            Daily date-wise 4 Credit Bureau dispute status updates, dispute letter generation (PDF/DOCX), and submission tracking
          </p>
        </div>
        {(user?.role === 'admin' || user?.role === 'employee') && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="emerald" onClick={() => setDailyBureauOpen(true)}>
              <Calendar className="w-4 h-4" /> Update Daily 4-Bureau Status
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" /> Prepare Dispute Case
            </Button>
          </div>
        )}
      </div>

      {/* Daily / Date-Wise 4-Bureau Dispute Status Board */}
      <Card accent="blue">
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              <span>4 Credit Bureaus — Daily / Date-Wise Dispute Status</span>
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              {user?.role === 'customer'
                ? 'Live date-wise status across TransUnion CIBIL, Experian, Equifax, and CRIF High Mark updated by your MyscoreIndia Advisor.'
                : user?.role === 'partner'
                ? 'Date-wise 4-bureau dispute progress for your referred customers.'
                : 'Daily status log per customer across all 4 credit bureaus (visible automatically to Customer & Partner).'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {user?.role !== 'customer' && (
              <Select
                className="h-9 w-48 text-xs"
                value={dailyFilterCustomer}
                onChange={(e) => setDailyFilterCustomer(e.target.value)}
              >
                <option value="all">All Customers</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.customerCode})
                  </option>
                ))}
              </Select>
            )}
            <Select
              className="h-9 w-44 text-xs"
              value={dailyFilterBureau}
              onChange={(e) => setDailyFilterBureau(e.target.value)}
            >
              <option value="all">All 4 Bureaus</option>
              {BUREAUS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
            <Input
              type="date"
              className="h-9 w-40 text-xs"
              value={dailyFilterDate}
              onChange={(e) => setDailyFilterDate(e.target.value)}
              title="Filter by update date"
            />
            {dailyFilterDate && (
              <Button size="sm" variant="ghost" onClick={() => setDailyFilterDate('')}>
                Clear Date
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* 4-Bureau Latest Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {latestByBureau.map(({ bureau, latest }) => (
              <div
                key={bureau}
                className="rounded-xl border border-slate-200 bg-gradient-to-br from-white to-slate-50/80 p-3.5 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{bureau}</span>
                  {latest ? (
                    <span className="font-mono text-[11px] font-semibold text-blue-700">
                      {formatDate(latest.statusDate)}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">No update</span>
                  )}
                </div>
                {latest ? (
                  <>
                    <div>
                      <StatusText status={latest.disputeStatus} />
                    </div>
                    {user?.role !== 'customer' && (
                      <p className="text-[11px] font-semibold text-slate-700 truncate">
                        {latest.customerName || custMap.get(latest.customerId)?.fullName || latest.customerId}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-600 line-clamp-2">{latest.remarks}</p>
                    {latest.referenceNumber && (
                      <p className="font-mono text-[10px] text-indigo-700 truncate">
                        Ref: {latest.referenceNumber}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Awaiting first daily dispute update for {bureau}.
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Date-Wise Chronological Log */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  {user?.role !== 'customer' && <Th>Customer</Th>}
                  <Th>Credit Bureau</Th>
                  <Th>Dispute Status</Th>
                  <Th>Ref / Docket No.</Th>
                  <Th>Daily Remarks</Th>
                  <Th>Updated By</Th>
                  {(user?.role === 'admin' || user?.role === 'employee') && (
                    <Th className="text-right">Action</Th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredBureauUpdates.map((u) => (
                  <tr key={u.id} className="hover:bg-blue-50/35">
                    <Td className="font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {formatDate(u.statusDate)}
                    </Td>
                    {user?.role !== 'customer' && (
                      <Td className="text-xs font-medium text-slate-900">
                        {u.customerName || custMap.get(u.customerId)?.fullName || u.customerId}
                      </Td>
                    )}
                    <Td className="text-xs font-semibold text-blue-900 whitespace-nowrap">
                      {u.bureauName}
                    </Td>
                    <Td><StatusText status={u.disputeStatus} /></Td>
                    <Td className="font-mono text-xs text-slate-700">{u.referenceNumber || '—'}</Td>
                    <Td className="text-xs text-slate-700 max-w-xs">{u.remarks}</Td>
                    <Td className="text-xs text-slate-500">{u.updatedByName || 'Advisor'}</Td>
                    {(user?.role === 'admin' || user?.role === 'employee') && (
                      <Td className="text-right">
                        <Button size="sm" variant="outline" onClick={() => openEditBureauModal(u)}>
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </Button>
                      </Td>
                    )}
                  </tr>
                ))}
                {filteredBureauUpdates.length === 0 && (
                  <tr>
                    <Td
                      colSpan={(user?.role === 'admin' || user?.role === 'employee' ? 8 : 7) as any}
                      className="text-center py-6 text-xs text-slate-500"
                    >
                      No daily 4-bureau status updates logged for the selected filters yet.
                    </Td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Case Management KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-blue-600" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Total Dispute Cases</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-blue-950 mt-1">
              {caseAnalytics.total}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Across all 4 credit bureaus</p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-emerald-600" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Cases Resolved</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
              {caseAnalytics.resolved}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Closed with lender confirmation</p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-indigo-600" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Externally Submitted</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-indigo-800 mt-1">
              {caseAnalytics.submitted}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Verified reference logged</p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-amber-500" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Pending Approval / Draft</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-1">
              {caseAnalytics.pendingAction}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Awaiting review or submission</p>
          </div>
        </div>
      </div>

      {/* Case Charts Row */}
      {disputes.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card accent="indigo" className="lg:col-span-5">
            <CardHeader>
              <CardTitle>Cases by Credit Bureau</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={caseAnalytics.bureauPie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {caseAnalytics.bureauPie.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card accent="emerald" className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Dispute Categories (Opened vs Resolved)</CardTitle>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Showing {caseAnalytics.rangedCount} cases in {chartRange} window
                </p>
              </div>
              <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                {(['1D', '1W', '1M', '1Y'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setChartRange(r)}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer ${
                      chartRange === r ? 'bg-indigo-700 text-white' : 'text-slate-600'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={caseAnalytics.categoryBars}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="opened" name="Total Cases" fill="#E11D48" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="resolved" name="Resolved" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search & Filterable Cases Data Table */}
      <Card accent="rose">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle>All Dispute Cases ({filteredDisputes.length})</CardTitle>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <Input
                className="pl-8 h-9 w-56 text-xs"
                placeholder="Search case, bank, ref..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select
              className="h-9 w-48 text-xs"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              {DISPUTE_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Dispute ID</Th>
                {user?.role !== 'customer' && <Th>Customer</Th>}
                <Th>Bureau / Bank</Th>
                <Th>Account</Th>
                <Th>Category</Th>
                <Th>Submission Ref</Th>
                <Th>Status</Th>
                <Th className="text-right">Letter &amp; Workflow</Th>
              </tr>
            </thead>
            <tbody>
              {filteredDisputes.map((d) => (
                <tr key={d.id}>
                  <Td className="font-mono text-xs font-semibold text-blue-900">{d.disputeCode}</Td>
                  {user?.role !== 'customer' && (
                    <Td className="text-xs font-medium">
                      {custMap.get(d.customerId)?.fullName || d.customerId}
                    </Td>
                  )}
                  <Td className="text-xs">
                    <p className="font-medium text-slate-900">{d.bureauName}</p>
                    <p className="text-slate-500">{d.bankName}</p>
                  </Td>
                  <Td className="font-mono text-xs">{d.loanAccountMasked}</Td>
                  <Td className="text-xs">{d.disputeCategory}</Td>
                  <Td className="font-mono text-xs">
                    {d.submissionConfirmed
                      ? `${d.referenceNumber} (${formatDate(d.submissionDate)})`
                      : 'Not Submitted'}
                  </Td>
                  <Td><StatusText status={d.status} /></Td>
                  <Td className="text-right space-x-1.5 whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => setViewDispute(d)}>
                      <Eye className="w-3.5 h-3.5" /> Details
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => exportDisputeLetterPDF(d)}>
                      <FileDown className="w-3.5 h-3.5" /> PDF
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => exportDisputeLetterDOCX(d)}>
                      <FileDown className="w-3.5 h-3.5" /> DOCX
                    </Button>
                    {(user?.role === 'admin' || user?.role === 'employee') && (
                      <Button size="sm" onClick={() => openManageModal(d)}>
                        Manage
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
              {filteredDisputes.length === 0 && (
                <tr>
                  <Td colSpan={8 as any} className="text-center py-8 text-xs text-slate-500">
                    No disputes match the current filter.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* Dispute Timeline & Details Drawer Modal (Customer / Partner / Staff Read) */}
      <Dialog
        open={Boolean(viewDispute)}
        onClose={() => setViewDispute(null)}
        title={viewDispute ? `Dispute Case · ${viewDispute.disputeCode}` : 'Dispute Details'}
        subtitle="Verified external submission tracking, lender response timeline, and dispute letter preview"
        maxWidth="max-w-2xl"
      >
        {viewDispute && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <div>
                <p className="text-slate-500">Credit Bureau</p>
                <p className="font-semibold text-slate-900 mt-0.5">{viewDispute.bureauName}</p>
              </div>
              <div>
                <p className="text-slate-500">Lender / Bank</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {viewDispute.bankName} ({viewDispute.loanAccountMasked})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Current Stage</p>
                <div className="mt-0.5">
                  <StatusText status={viewDispute.status} />
                </div>
              </div>
              <div>
                <p className="text-slate-500">Submission Reference</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {viewDispute.submissionConfirmed
                    ? `${viewDispute.referenceNumber} (${formatDate(viewDispute.submissionDate)})`
                    : 'Pending submission'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Submitted By</p>
                <p className="font-medium text-slate-900 mt-0.5">
                  {viewDispute.submittedByRole || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Response Date</p>
                <p className="font-mono text-slate-900 mt-0.5">
                  {viewDispute.responseDate ? formatDate(viewDispute.responseDate) : 'Awaiting'}
                </p>
              </div>
            </div>

            {viewDispute.resolutionRemarks && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <p className="font-semibold text-emerald-900 mb-1">Advisor / Bureau Remarks</p>
                <p className="text-emerald-950">{viewDispute.resolutionRemarks}</p>
              </div>
            )}

            <div>
              <p className="font-semibold text-slate-700 mb-1.5">Dispute Representation Letter</p>
              <pre className="whitespace-pre-wrap font-mono text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-3.5 max-h-60 overflow-y-auto text-slate-800">
                {viewDispute.disputeLetterContent || 'Letter content not recorded.'}
              </pre>
            </div>
          </div>
        )}
      </Dialog>

      {/* Prepare Dispute Modal */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Prepare New Dispute" maxWidth="max-w-2xl">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Customer *</Label>
              <Select required value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
                <option value="">Select Customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.fullName} ({c.customerCode})</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Bureau *</Label>
              <Select value={form.bureauName} onChange={(e) => setForm({ ...form, bureauName: e.target.value })}>
                <option value="TransUnion CIBIL">TransUnion CIBIL</option>
                <option value="Experian">Experian</option>
                <option value="Equifax">Equifax</option>
                <option value="CRIF High Mark">CRIF High Mark</option>
              </Select>
            </div>
            <div>
              <Label>Bank / NBFC Name *</Label>
              <Input required value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            </div>
            <div>
              <Label>Loan Account (auto-masked) *</Label>
              <Input required value={form.loanAccountMasked} onChange={(e) => setForm({ ...form, loanAccountMasked: e.target.value })} />
            </div>
            <div>
              <Label>Dispute Category *</Label>
              <Select value={form.disputeCategory} onChange={(e) => setForm({ ...form, disputeCategory: e.target.value })}>
                {ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <Label>Existing Report Status *</Label>
              <Input required value={form.existingReportStatus} onChange={(e) => setForm({ ...form, existingReportStatus: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>Expected Correction *</Label>
            <Input required value={form.expectedCorrection} onChange={(e) => setForm({ ...form, expectedCorrection: e.target.value })} />
          </div>
          <div>
            <Label>Custom Dispute Letter Content (leave blank to generate official template)</Label>
            <Textarea
              className="min-h-[120px]"
              value={form.disputeLetterContent}
              onChange={(e) => setForm({ ...form, disputeLetterContent: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Generating...' : 'Save Draft Dispute'}</Button>
          </div>
        </form>
      </Dialog>

      {/* Manage Dispute Modal */}
      <Dialog
        open={Boolean(editDispute)}
        onClose={() => setEditDispute(null)}
        title={editDispute ? `Manage Dispute ${editDispute.disputeCode}` : 'Manage Dispute'}
        subtitle="Edit letter text, approve workflow stage, and record verified external submission reference."
        maxWidth="max-w-3xl"
      >
        {editDispute && (
          <form onSubmit={handleUpdateDispute} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Dispute Status</Label>
                <Select
                  value={updateForm.status}
                  onChange={(e) => setUpdateForm({ ...updateForm, status: e.target.value })}
                >
                  {DISPUTE_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Submitted By</Label>
                <Select
                  value={updateForm.submittedByRole}
                  onChange={(e) => setUpdateForm({ ...updateForm, submittedByRole: e.target.value })}
                >
                  <option value="Customer">Customer</option>
                  <option value="Authorized Representative">Authorized Representative</option>
                </Select>
              </div>
              <div>
                <Label>Submission Date</Label>
                <Input
                  type="date"
                  value={updateForm.submissionDate}
                  onChange={(e) => setUpdateForm({ ...updateForm, submissionDate: e.target.value })}
                />
              </div>
              <div>
                <Label>Bureau / Bank Reference Number</Label>
                <Input
                  placeholder="e.g. CIBIL-DR-992184"
                  value={updateForm.referenceNumber}
                  onChange={(e) => setUpdateForm({ ...updateForm, referenceNumber: e.target.value })}
                />
              </div>
              <div>
                <Label>Response Date</Label>
                <Input
                  type="date"
                  value={updateForm.responseDate}
                  onChange={(e) => setUpdateForm({ ...updateForm, responseDate: e.target.value })}
                />
              </div>
              <div>
                <Label>Resolution Remarks</Label>
                <Input
                  value={updateForm.resolutionRemarks}
                  onChange={(e) => setUpdateForm({ ...updateForm, resolutionRemarks: e.target.value })}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded p-3">
              <input
                type="checkbox"
                checked={updateForm.submissionConfirmed}
                onChange={(e) => setUpdateForm({ ...updateForm, submissionConfirmed: e.target.checked })}
                className="accent-blue-800"
              />
              <span>
                Confirm external submission has been completed and reference number recorded above.
              </span>
            </label>

            <div>
              <Label>Editable Dispute Letter</Label>
              <Textarea
                className="min-h-[180px] font-mono text-xs"
                value={updateForm.disputeLetterContent}
                onChange={(e) => setUpdateForm({ ...updateForm, disputeLetterContent: e.target.value })}
              />
            </div>

            <div className="flex justify-between items-center pt-2">
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportDisputeLetterPDF({
                      ...editDispute,
                      disputeLetterContent: updateForm.disputeLetterContent,
                    })
                  }
                >
                  Download PDF
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportDisputeLetterDOCX({
                      ...editDispute,
                      disputeLetterContent: updateForm.disputeLetterContent,
                    })
                  }
                >
                  Download DOCX
                </Button>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setEditDispute(null)}>
                  Cancel
                </Button>
                <Button type="submit">Save Dispute Changes</Button>
              </div>
            </div>
          </form>
        )}
      </Dialog>
      {/* Admin Daily / Date-Wise 4-Bureau Dispute Status Modal */}
      <Dialog
        open={dailyBureauOpen}
        onClose={() => setDailyBureauOpen(false)}
        title="Update Daily 4-Bureau Dispute Status"
        subtitle="Log date-wise dispute progress across CIBIL, Experian, Equifax & CRIF High Mark. Updates appear immediately in Customer & Partner portals."
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleCreateDailyBureauUpdates} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-blue-50/50 border border-blue-200 rounded-xl p-3">
            <div>
              <Label>Customer *</Label>
              <Select
                required
                value={dailyForm.customerId}
                onChange={(e) => setDailyForm({ ...dailyForm, customerId: e.target.value })}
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
              <Label>Status Date *</Label>
              <Input
                required
                type="date"
                value={dailyForm.statusDate}
                onChange={(e) => setDailyForm({ ...dailyForm, statusDate: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {BUREAUS.map((bureau) => {
              const entry = dailyForm.entries[bureau];
              return (
                <div
                  key={bureau}
                  className={`border rounded-xl p-3.5 space-y-2.5 transition-colors ${
                    entry.include
                      ? 'border-emerald-300 bg-emerald-50/20'
                      : 'border-slate-200 bg-slate-50/50 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entry.include}
                        onChange={(e) =>
                          setDailyForm((prev) => ({
                            ...prev,
                            entries: {
                              ...prev.entries,
                              [bureau]: { ...prev.entries[bureau], include: e.target.checked },
                            },
                          }))
                        }
                        className="accent-emerald-700"
                      />
                      <span>{bureau}</span>
                    </label>
                    {entry.include && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <Label>Dispute Status</Label>
                      <Select
                        disabled={!entry.include}
                        value={entry.disputeStatus}
                        onChange={(e) =>
                          setDailyForm((prev) => ({
                            ...prev,
                            entries: {
                              ...prev.entries,
                              [bureau]: { ...prev.entries[bureau], disputeStatus: e.target.value },
                            },
                          }))
                        }
                      >
                        {BUREAU_DISPUTE_STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Reference / Docket No.</Label>
                      <Input
                        disabled={!entry.include}
                        placeholder="Optional ref no."
                        value={entry.referenceNumber}
                        onChange={(e) =>
                          setDailyForm((prev) => ({
                            ...prev,
                            entries: {
                              ...prev.entries,
                              [bureau]: { ...prev.entries[bureau], referenceNumber: e.target.value },
                            },
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Daily Status Remarks</Label>
                    <Input
                      disabled={!entry.include}
                      placeholder={`e.g. ${bureau} dispute escalation sent / bank update awaited`}
                      value={entry.remarks}
                      onChange={(e) =>
                        setDailyForm((prev) => ({
                          ...prev,
                          entries: {
                            ...prev.entries,
                            [bureau]: { ...prev.entries[bureau], remarks: e.target.value },
                          },
                        }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDailyBureauOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={dailyBusy}>
              {dailyBusy ? 'Saving Updates...' : 'Publish Daily 4-Bureau Status'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Single Bureau Daily Update Modal */}
      <Dialog
        open={Boolean(editBureauRow)}
        onClose={() => setEditBureauRow(null)}
        title={editBureauRow ? `Edit ${editBureauRow.bureauName} Status` : 'Edit Bureau Status'}
        subtitle={editBureauRow ? `Customer: ${editBureauRow.customerName || editBureauRow.customerId}` : ''}
      >
        {editBureauRow && (
          <form onSubmit={handleSaveEditBureauRow} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Status Date *</Label>
                <Input
                  required
                  type="date"
                  value={editBureauForm.statusDate}
                  onChange={(e) => setEditBureauForm({ ...editBureauForm, statusDate: e.target.value })}
                />
              </div>
              <div>
                <Label>Dispute Status *</Label>
                <Select
                  value={editBureauForm.disputeStatus}
                  onChange={(e) =>
                    setEditBureauForm({ ...editBureauForm, disputeStatus: e.target.value })
                  }
                >
                  {BUREAU_DISPUTE_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              </div>
            </div>
            <div>
              <Label>Reference / Docket Number</Label>
              <Input
                value={editBureauForm.referenceNumber}
                onChange={(e) =>
                  setEditBureauForm({ ...editBureauForm, referenceNumber: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Remarks *</Label>
              <Textarea
                required
                value={editBureauForm.remarks}
                onChange={(e) => setEditBureauForm({ ...editBureauForm, remarks: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditBureauRow(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Status Update</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
