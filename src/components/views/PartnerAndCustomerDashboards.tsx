import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Upload,
  CheckCircle2,
  Clock,
  Eye,
  AlertCircle,
  ShieldCheck,
  FileDown,
  FileSpreadsheet,
  Calendar,
} from 'lucide-react';
import { sendPasswordResetEmail, updatePassword } from 'firebase/auth';
import { where } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import { auth } from '../../lib/firebase.ts';
import {
  appendAuditLog,
  clampStr,
  cleanId,
  createNotification,
  createRecord,
  getDocumentById,
  getStorageFileDownloadUrl,
  listCollection,
  secureServerPost,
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
  Th,
} from '../ui/primitives.tsx';
import type { NavTab } from '../layout/CrmShell.tsx';

const BUREAUS = ['TransUnion CIBIL', 'Experian', 'Equifax', 'CRIF High Mark'] as const;

export function PartnerDashboardView({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { user } = useAuth();
  const [partner, setPartner] = useState<any>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [bureauUpdates, setBureauUpdates] = useState<any[]>([]);
  const [bureauCustFilter, setBureauCustFilter] = useState<string>('all');
  const [bureauDateFilter, setBureauDateFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.uid) return;
    setLoading(true);
    Promise.all([
      listCollection('partners', [where('ownerUid', '==', user.uid)]),
      listCollection('customers', [where('partnerUid', '==', user.uid)]),
      listCollection('leads', [where('partnerUid', '==', user.uid)]),
      listCollection('subscriptions', [where('partnerUid', '==', user.uid)]),
      listCollection('partner_commissions', [where('partnerUid', '==', user.uid)]),
      listCollection('bureau_dispute_updates', [where('partnerUid', '==', user.uid)]).catch(() => []),
    ])
      .then(([ptrs, custs, lds, subs, comms, bUpdates]) => {
        setPartner(ptrs[0] || null);
        setCustomers(custs);
        setLeads(lds);
        setSubscriptions(subs);
        setCommissions(comms);
        setBureauUpdates(
          [...bUpdates].sort((a, b) => {
            const dCmp = String(b.statusDate || '').localeCompare(String(a.statusDate || ''));
            if (dCmp !== 0) return dCmp;
            return tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt));
          })
        );
      })
      .finally(() => setLoading(false));
  }, [user?.uid]);

  const metrics = useMemo(() => {
    const activeCases = customers.filter((c) =>
      ['active', 'in_analysis', 'dispute_in_progress'].includes(c.status)
    ).length;
    const completedCases = customers.filter((c) => c.status === 'completed').length;
    const activeSubs = subscriptions.filter((s) => s.serviceStatus === 'active').length;
    const commissionEarned = commissions
      .filter((c) => c.status !== 'reversed')
      .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
    const commissionPending = commissions
      .filter((c) => c.status === 'pending' || c.status === 'approved')
      .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
    const commissionPaid = commissions
      .filter((c) => c.status === 'paid')
      .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
    return {
      totalCustomers: customers.length,
      activeCases,
      completedCases,
      totalLeads: leads.length,
      activeSubs,
      commissionEarned,
      commissionPending,
      commissionPaid,
    };
  }, [customers, leads, subscriptions, commissions]);

  const filteredCustomers = useMemo(() => {
    if (statusFilter === 'all') return customers;
    return customers.filter((c) => c.status === statusFilter);
  }, [customers, statusFilter]);

  const partnerCustMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const filteredPartnerBureauUpdates = useMemo(() => {
    return bureauUpdates.filter((u) => {
      if (bureauCustFilter !== 'all' && u.customerId !== bureauCustFilter) return false;
      if (bureauDateFilter && u.statusDate !== bureauDateFilter) return false;
      return true;
    });
  }, [bureauUpdates, bureauCustFilter, bureauDateFilter]);

  const partnerLatestByBureau = useMemo(() => {
    const scope =
      bureauCustFilter !== 'all'
        ? bureauUpdates.filter((u) => u.customerId === bureauCustFilter)
        : bureauUpdates;
    return BUREAUS.map((b) => ({
      bureau: b,
      latest: scope.find((u) => u.bureauName === b) || null,
    }));
  }, [bureauUpdates, bureauCustFilter]);

  const attentionItems = useMemo(() => {
    const items: Array<{ title: string; detail: string; tab: NavTab }> = [];
    if (partner?.partnerStatus !== 'active') {
      items.push({
        title: 'Partner Approval Pending',
        detail: 'Admin KYC review is required before onboarding new customers.',
        tab: 'profile',
      });
    }
    const onHold = customers.filter((c) => c.status === 'on_hold');
    if (onHold.length) {
      items.push({
        title: `${onHold.length} Case(s) On Hold`,
        detail: 'Upload requested KYC or credit report PDFs to resume analysis.',
        tab: 'documents',
      });
    }
    const pendingLeads = leads.filter((l) => l.status === 'Documents Pending');
    if (pendingLeads.length) {
      items.push({
        title: `${pendingLeads.length} Lead(s) Waiting on Documents`,
        detail: 'Follow up with prospects to submit bureau PDFs.',
        tab: 'leads',
      });
    }
    return items;
  }, [partner, customers, leads]);

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading Partner Portal...</div>;
  }

  const statPalette = [
    { label: 'My Customers', value: metrics.totalCustomers, bar: 'bg-blue-600', text: 'text-blue-900' },
    { label: 'Active Cases', value: metrics.activeCases, bar: 'bg-indigo-600', text: 'text-indigo-900' },
    { label: 'Completed Cases', value: metrics.completedCases, bar: 'bg-emerald-600', text: 'text-emerald-800' },
    { label: 'Commission Earned', value: formatINR(metrics.commissionEarned), bar: 'bg-amber-500', text: 'text-amber-800' },
    { label: 'Active Subscriptions', value: metrics.activeSubs, bar: 'bg-teal-600', text: 'text-teal-800' },
    { label: 'Commission Pending', value: formatINR(metrics.commissionPending), bar: 'bg-orange-500', text: 'text-orange-800' },
    { label: 'Commission Paid', value: formatINR(metrics.commissionPaid), bar: 'bg-emerald-700', text: 'text-emerald-900' },
    { label: 'My Leads', value: metrics.totalLeads, bar: 'bg-sky-600', text: 'text-sky-900' },
  ];

  const cardTopBars = ['bg-blue-600', 'bg-emerald-600', 'bg-indigo-600', 'bg-amber-500', 'bg-teal-600'];

  return (
    <div className="space-y-6">
      {/* Executive Partner Banner */}
      <div className="rounded-xl overflow-hidden bg-gradient-to-r from-[#0B3B36] via-[#0F766E] to-[#059669] text-white shadow-md">
        <div className="h-1 w-full spectrum-bar" />
        <div className="px-5 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              {partner?.firmName || 'Channel Partner Portal'}
            </h2>
            <p className="text-xs text-emerald-100 mt-1">
              Partner ID: <span className="font-mono font-bold text-amber-300">{partner?.partnerCode || '—'}</span> ·{' '}
              {partner?.district}, {partner?.state} · KYC:{' '}
              <span className="font-semibold text-white uppercase">{partner?.kycStatus || 'pending'}</span>
            </p>
          </div>
          {partner?.partnerStatus === 'active' && (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="bg-white/95 text-slate-900 border-0 hover:bg-white"
                onClick={() => onNavigate('leads')}
              >
                Add Lead
              </Button>
              <Button size="sm" variant="amber" onClick={() => onNavigate('customers')}>
                Register Customer
              </Button>
            </div>
          )}
        </div>
      </div>

      {partner?.partnerStatus !== 'active' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          Your Partner account is currently <strong>{partner?.partnerStatus || 'pending_approval'}</strong>.
          Administrator KYC approval is required before you can register new customers or accrue commissions.
        </div>
      )}

      {/* Top Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {statPalette.map((item) => (
          <div
            key={item.label}
            className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-2xs"
          >
            <div className={`h-1 w-full ${item.bar}`} />
            <div className="p-4">
              <p className="text-xs font-semibold text-slate-500">{item.label}</p>
              <p className={`font-mono tabular-nums text-xl font-bold mt-1.5 ${item.text}`}>
                {item.value}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* 3-Column Partner Mix / Recent Activity / Attention Needed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card accent="teal">
          <CardHeader>
            <CardTitle>Portfolio Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {[
              { label: 'Active / In Analysis', count: metrics.activeCases, color: 'bg-blue-600' },
              {
                label: 'Dispute In Progress',
                count: customers.filter((c) => c.status === 'dispute_in_progress').length,
                color: 'bg-rose-500',
              },
              { label: 'Completed Cases', count: metrics.completedCases, color: 'bg-emerald-600' },
              {
                label: 'On Hold',
                count: customers.filter((c) => c.status === 'on_hold').length,
                color: 'bg-amber-500',
              },
            ].map((row) => {
              const pct = metrics.totalCustomers ? Math.round((row.count / metrics.totalCustomers) * 100) : 0;
              return (
                <div key={row.label} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-700 font-semibold">{row.label}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card accent="amber">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent Commission Updates</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('commissions')}>
              Statement
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-slate-100">
              {commissions.slice(0, 4).map((cm) => (
                <div
                  key={cm.id}
                  className="px-5 py-3 flex items-center justify-between text-xs hover:bg-amber-50/35"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900">{cm.commissionCode}</p>
                    <p className="text-slate-500">
                      {partner?.commissionType === 'fixed'
                        ? `Fixed ${formatINR(cm.commissionRate)}`
                        : `Rate ${cm.commissionRate}%`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono tabular-nums font-bold text-amber-800">
                      {formatINR(cm.commissionAmount)}
                    </p>
                    <StatusText status={cm.status} />
                  </div>
                </div>
              ))}
              {commissions.length === 0 && (
                <p className="p-5 text-xs text-slate-500">
                  Commissions appear automatically after Admin verifies client payments.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card accent="rose">
          <CardHeader>
            <CardTitle>Attention Needed</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {attentionItems.length ? (
              attentionItems.map((it) => (
                <button
                  key={it.title}
                  type="button"
                  onClick={() => onNavigate(it.tab)}
                  className="w-full text-left p-3 rounded-lg border border-amber-200/80 hover:border-amber-400 bg-amber-50/50 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{it.title}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">{it.detail}</p>
                </button>
              ))
            ) : (
              <p className="text-xs text-emerald-700 font-medium">
                All client files and KYC items are up to date.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Filter Tabs + Customer Portfolio Cards Grid */}
      <Card accent="blue">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle>My Client Portfolio ({filteredCustomers.length})</CardTitle>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'in_analysis', label: 'In Analysis' },
              { id: 'dispute_in_progress', label: 'Disputes' },
              { id: 'completed', label: 'Completed' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-gradient-to-r from-teal-700 to-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {filteredCustomers.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCustomers.map((c, idx) => (
                <div
                  key={c.id}
                  className="border border-slate-200 rounded-xl overflow-hidden bg-white flex flex-col justify-between shadow-2xs hover:shadow-sm transition-shadow"
                >
                  <div className={`h-1 w-full ${cardTopBars[idx % cardTopBars.length]}`} />
                  <div className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 truncate">{c.fullName}</p>
                        <p className="font-mono text-[11px] text-indigo-700">{c.customerCode}</p>
                      </div>
                      <StatusText status={c.status} />
                    </div>
                    <div className="text-xs text-slate-600 space-y-1">
                      <p>
                        Mobile: <span className="font-mono">{c.mobile}</span>
                      </p>
                      <p>Location: {[c.city, c.state].filter(Boolean).join(', ') || '—'}</p>
                      <p>
                        Registered: <span className="font-mono">{formatDate(c.registrationDate)}</span>
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={() => onNavigate('documents')}
                        className="text-emerald-700 font-semibold hover:underline cursor-pointer"
                      >
                        Upload Docs
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('reports_upload')}
                        className="text-blue-700 font-semibold hover:underline cursor-pointer"
                      >
                        Credit Reports →
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-4 text-center">
              No customers found in this category.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Client 4-Bureau Daily / Date-Wise Dispute Status */}
      <Card accent="rose">
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-rose-600" />
              <span>Client 4-Bureau Daily / Date-Wise Dispute Status</span>
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Daily updates logged by MyscoreIndia Advisors across CIBIL, Experian, Equifax &amp; CRIF High Mark for your referred customers
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select
              className="h-9 w-48 text-xs"
              value={bureauCustFilter}
              onChange={(e) => setBureauCustFilter(e.target.value)}
            >
              <option value="all">All Referred Clients</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.customerCode})
                </option>
              ))}
            </Select>
            <Input
              type="date"
              className="h-9 w-40 text-xs"
              value={bureauDateFilter}
              onChange={(e) => setBureauDateFilter(e.target.value)}
            />
            {bureauDateFilter && (
              <Button size="sm" variant="ghost" onClick={() => setBureauDateFilter('')}>
                Clear Date
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => onNavigate('disputes')}>
              Full Tracker
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {partnerLatestByBureau.map(({ bureau, latest }) => (
              <div
                key={bureau}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-col justify-between gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{bureau}</span>
                  <span className="font-mono text-[11px] text-blue-700">
                    {latest ? formatDate(latest.statusDate) : '—'}
                  </span>
                </div>
                {latest ? (
                  <>
                    <StatusText status={latest.disputeStatus} />
                    <p className="text-[11px] font-semibold text-slate-700 truncate">
                      {latest.customerName || partnerCustMap.get(latest.customerId)?.fullName || latest.customerId}
                    </p>
                    <p className="text-[11px] text-slate-600 line-clamp-2">{latest.remarks}</p>
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500">No daily updates yet.</p>
                )}
              </div>
            ))}
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Client</Th>
                  <Th>Bureau</Th>
                  <Th>Status</Th>
                  <Th>Ref No.</Th>
                  <Th>Remarks</Th>
                </tr>
              </thead>
              <tbody>
                {filteredPartnerBureauUpdates.slice(0, 12).map((u) => (
                  <tr key={u.id}>
                    <Td className="font-mono text-xs font-semibold whitespace-nowrap">
                      {formatDate(u.statusDate)}
                    </Td>
                    <Td className="text-xs font-medium text-slate-900">
                      {u.customerName || partnerCustMap.get(u.customerId)?.fullName || u.customerId}
                    </Td>
                    <Td className="text-xs font-semibold text-blue-900 whitespace-nowrap">
                      {u.bureauName}
                    </Td>
                    <Td><StatusText status={u.disputeStatus} /></Td>
                    <Td className="font-mono text-xs">{u.referenceNumber || '—'}</Td>
                    <Td className="text-xs text-slate-700 max-w-sm">{u.remarks}</Td>
                  </tr>
                ))}
                {filteredPartnerBureauUpdates.length === 0 && (
                  <tr>
                    <Td colSpan={6 as any} className="text-center py-6 text-xs text-slate-500">
                      No daily 4-bureau status updates logged for your clients yet.
                    </Td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function CustomerDashboardView({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { user, notify } = useAuth();
  const [customer, setCustomer] = useState<any>(null);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [creditReports, setCreditReports] = useState<any[]>([]);
  const [analyses, setAnalyses] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [bureauUpdates, setBureauUpdates] = useState<any[]>([]);
  const [followups, setFollowups] = useState<any[]>([]);
  const [bureauFilter, setBureauFilter] = useState<string>('all');
  const [bureauDateFilter, setBureauDateFilter] = useState<string>('');
  const [docTab, setDocTab] = useState<'customer' | 'advisor'>('customer');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [docType, setDocType] = useState('Proof of ID');
  const [docTitle, setDocTitle] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const custKey = user.customerId || user.uid;
      const [
        custDoc,
        custRows,
        subRows,
        payRows,
        docRows,
        repRows,
        anaRows,
        dispRows,
        bUpdateRows,
        fupRows,
      ] = await Promise.all([
        user.customerId ? getDocumentById('customers', user.customerId).catch(() => null) : Promise.resolve(null),
        listCollection('customers', [where('ownerUid', '==', user.uid)]).catch(() => []),
        listCollection('subscriptions', [where('customerId', '==', custKey)]).catch(() => []),
        listCollection('payments', [where('customerId', '==', custKey)]).catch(() => []),
        listCollection('customer_documents', [where('customerId', '==', custKey)]).catch(() => []),
        listCollection('credit_reports', [where('customerId', '==', custKey)]).catch(() => []),
        listCollection('report_analyses', [
          where('customerId', '==', custKey),
          where('status', '==', 'completed'),
          where('allowCustomerDownload', '==', true),
        ]).catch(() => []),
        listCollection('disputes', [where('customerId', '==', custKey)]).catch(() => []),
        listCollection('bureau_dispute_updates', [where('customerId', '==', custKey)]).catch(() => []),
        listCollection('followups', [where('customerId', '==', custKey)]).catch(() => []),
      ]);
      setCustomer(custDoc || custRows[0] || null);
      setSubscriptions(subRows);
      setPayments(payRows);
      setDocuments(docRows);
      setCreditReports(
        [...repRows].sort((a, b) => {
          const dCmp = String(b.reportDate || '').localeCompare(String(a.reportDate || ''));
          if (dCmp !== 0) return dCmp;
          return tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt));
        })
      );
      setAnalyses(
        [...anaRows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)))
      );
      setDisputes(dispRows);
      setBureauUpdates(
        [...bUpdateRows].sort((a, b) => {
          const dCmp = String(b.statusDate || '').localeCompare(String(a.statusDate || ''));
          if (dCmp !== 0) return dCmp;
          return tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt));
        })
      );
      setFollowups(fupRows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user?.uid, user?.customerId]);

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || !user?.uid) return;
    setUploading(true);
    try {
      let storagePath = '';
      let fileName = '';
      if (docFile) {
        const up = await uploadFileToFirebaseStorage({
          folder: 'customer_documents',
          customerUidOrId: user.uid,
          partnerUid: customer.partnerUid || '',
          file: docFile,
        });
        storagePath = up.storagePath;
        fileName = up.fileName;
      }
      const id = cleanId('DOC');
      await createRecord('customer_documents', id, {
        customerId: customer.id,
        customerUid: user.uid,
        partnerUid: customer.partnerUid || '',
        uploadedByUid: user.uid,
        uploadedByRole: 'customer',
        documentType: clampStr(docType, 64),
        title: clampStr(docTitle || docType, 160),
        fileName: clampStr(fileName, 200),
        storagePath: clampStr(storagePath, 400),
        verificationStatus: 'pending',
        allowCustomerDownload: true,
        isDemo: false,
      });
      await createNotification({
        targetRole: 'admin',
        eventType: 'Document Uploaded',
        title: `Client Uploaded ${docType}`,
        message: `${customer.fullName} (${customer.customerCode}) uploaded ${docTitle || docType} for verification.`,
      }).catch(() => {});
      setUploadOpen(false);
      setDocTitle('');
      setDocFile(null);
      notify('Document uploaded securely to your Document Center.');
      await loadData();
    } catch (err: any) {
      notify(err.message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const openFile = async (storagePath: string) => {
    if (!storagePath) {
      notify('No file attached to this record yet.', 'error');
      return;
    }
    try {
      const url = await getStorageFileDownloadUrl(storagePath);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      notify(err.message || 'Unable to generate secure download URL.', 'error');
    }
  };

  const handleDownloadPdf = async (storagePath?: string, fileName?: string) => {
    if (!storagePath) {
      notify('PDF file not uploaded yet.', 'error');
      return;
    }
    try {
      await triggerStorageFileDownload(storagePath, fileName);
    } catch (err: any) {
      notify(err.message || 'Unable to download PDF.', 'error');
    }
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading Client Portal...</div>;
  }

  const latestReportByBureau = BUREAUS.map((b) => ({
    bureau: b,
    report: creditReports.find((r) => r.bureauName === b) || null,
  }));

  const latestBureauDisputeByBureau = BUREAUS.map((b) => ({
    bureau: b,
    latest: bureauUpdates.find((u) => u.bureauName === b) || null,
  }));

  const visibleBureauUpdates = bureauUpdates.filter((u) => {
    if (bureauFilter !== 'all' && u.bureauName !== bureauFilter) return false;
    if (bureauDateFilter && u.statusDate !== bureauDateFilter) return false;
    return true;
  });

  const activeSub = subscriptions[0];
  const latestPayment = payments[0];
  const latestAnalysis = analyses[0];
  const activeDisputesCount = disputes.filter(
    (d) => !['Resolved', 'Closed - Verified', 'Rejected'].includes(d.status)
  ).length;
  const pendingDocsCount = documents.filter((d) => d.verificationStatus === 'pending').length;
  const nextFollowup = followups.find((f) => f.status === 'pending')?.scheduledDate || 'Not scheduled';

  const uploadedByYou = documents.filter((d) => d.uploadedByRole === 'customer');
  const uploadedByAdvisor = documents.filter((d) => d.uploadedByRole !== 'customer');
  const visibleDocs = docTab === 'customer' ? uploadedByYou : uploadedByAdvisor;

  const checklistItems = [
    { label: 'Proof of ID (Aadhaar / Passport)', types: ['Proof of ID', 'Aadhaar Card'] },
    { label: 'PAN Card Copy', types: ['PAN Card'] },
    { label: 'Latest Credit Report PDF', types: ['Credit Report PDF'] },
    { label: 'NOC / Settlement Letter (if closed)', types: ['NOC / Settlement Letter', 'Bank Statement'] },
  ];

  const summaryCards = [
    { label: 'Customer ID', value: customer?.customerCode || '—', tab: 'profile' as NavTab, bar: 'bg-indigo-600', text: 'text-indigo-900' },
    { label: 'Active Package', value: activeSub?.packageName || 'Not Enrolled', tab: 'packages' as NavTab, bar: 'bg-blue-600', text: 'text-blue-900' },
    { label: 'Service Status', value: (customer?.status || 'active').replace(/_/g, ' '), tab: 'disputes' as NavTab, bar: 'bg-emerald-600', text: 'text-emerald-800' },
    { label: 'Payment Status', value: latestPayment?.verificationStatus || 'No Payment', tab: 'payments' as NavTab, bar: 'bg-teal-600', text: 'text-teal-800' },
    { label: 'Pending Documents', value: pendingDocsCount, tab: 'documents' as NavTab, bar: 'bg-amber-500', text: 'text-amber-800' },
    { label: 'Latest Report Analysis', value: latestAnalysis?.status || 'Awaiting Upload', tab: 'analysis' as NavTab, bar: 'bg-sky-600', text: 'text-sky-900' },
    { label: 'Active Disputes', value: activeDisputesCount, tab: 'disputes' as NavTab, bar: 'bg-rose-600', text: 'text-rose-800' },
    { label: 'Next Follow-up Date', value: nextFollowup, tab: 'notifications' as NavTab, bar: 'bg-violet-600', text: 'text-violet-900' },
  ];

  return (
    <div className="space-y-6">
      {/* Client Hero Banner */}
      <div className="rounded-xl overflow-hidden bg-gradient-to-r from-[#2E1065] via-[#4338CA] to-[#2563EB] text-white shadow-md">
        <div className="h-1 w-full spectrum-bar" />
        <div className="px-5 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Welcome, {customer?.fullName || user?.fullName}
            </h2>
            <p className="text-xs text-indigo-100 mt-1">
              Personal Advisory Workspace ·{' '}
              <span className="font-mono font-semibold text-amber-300">
                {customer?.customerCode || '—'}
              </span>{' '}
              · Registered {formatDate(customer?.registrationDate)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="bg-white/95 text-slate-900 border-0 hover:bg-white"
              onClick={() => setUploadOpen(true)}
            >
              <Upload className="w-3.5 h-3.5" /> Upload Document
            </Button>
            <Button size="sm" variant="amber" onClick={() => onNavigate('tickets')}>
              Raise Support Ticket
            </Button>
          </div>
        </div>
      </div>

      {/* 8 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {summaryCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.tab)}
            className="text-left bg-white border border-slate-200/90 rounded-xl overflow-hidden hover:border-indigo-400 hover:shadow-sm transition-all cursor-pointer"
          >
            <div className={`h-1 w-full ${card.bar}`} />
            <div className="p-4">
              <p className="text-xs font-semibold text-slate-500">{card.label}</p>
              <p className={`font-mono text-sm font-bold mt-1.5 truncate capitalize ${card.text}`}>
                {String(card.value)}
              </p>
            </div>
          </button>
        ))}
      </div>

      {/* 4-Bureau Credit Reports & Analysis Report PDF Downloads */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card accent="emerald" className="lg:col-span-7">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>My 4-Bureau Credit Reports (PDF Download)</span>
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Download your latest uploaded TransUnion CIBIL, Experian, Equifax &amp; CRIF High Mark PDFs
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => onNavigate('reports_upload')}>
              All Versions ({creditReports.length})
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {latestReportByBureau.map(({ bureau, report }) => (
                <div
                  key={bureau}
                  className="rounded-xl border border-slate-200 bg-gradient-to-br from-white to-emerald-50/25 p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{bureau}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {report
                          ? `${formatDate(report.reportDate)} · v${report.versionNumber || 1}`
                          : 'Awaiting advisor upload'}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-emerald-800">
                      {report?.creditScore ?? '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="text-[11px] text-slate-500 truncate">
                      {report?.fileName || (report ? report.reportCode : 'Not uploaded')}
                    </span>
                    <Button
                      size="sm"
                      variant={report?.storagePath && report?.allowCustomerDownload ? 'emerald' : 'outline'}
                      disabled={!report?.storagePath || !report?.allowCustomerDownload}
                      onClick={() => handleDownloadPdf(report?.storagePath, report?.fileName)}
                    >
                      <FileDown className="w-3.5 h-3.5" /> Download PDF
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card accent="blue" className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-700" />
                <span>My Credit Analysis Reports</span>
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Completed advisor analysis PDFs ready for download
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => onNavigate('analysis')}>
              View All ({analyses.length})
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {analyses.slice(0, 3).map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-blue-950 truncate">
                      {a.reportTitle || a.analysisCode}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {a.analysisCode} · {formatDate(a.reportDate || tsToIso(a.createdAt))}
                    </p>
                  </div>
                  <StatusText status="completed" />
                </div>
                <p className="text-[11px] text-slate-600 line-clamp-2">{a.summaryObservations}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {a.storagePath && (
                    <Button
                      size="sm"
                      variant="emerald"
                      onClick={() => handleDownloadPdf(a.storagePath, a.fileName)}
                    >
                      <FileDown className="w-3.5 h-3.5" /> Download Analysis PDF
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      exportAnalysisReportPDF({
                        ...a,
                        customerName: customer?.fullName || user?.fullName || '',
                        customerCode: customer?.customerCode || '',
                      })
                    }
                  >
                    <FileDown className="w-3.5 h-3.5" /> Summary PDF
                  </Button>
                </div>
              </div>
            ))}
            {analyses.length === 0 && (
              <p className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-200 rounded-xl">
                Your Advisor will publish your downloadable Credit Analysis Report PDF here once review is completed.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 4 Credit Bureaus — Daily / Date-Wise Dispute Status */}
      <Card accent="rose">
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-rose-600" />
              <span>4 Credit Bureaus — Daily / Date-Wise Dispute Status</span>
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Daily progress across TransUnion CIBIL, Experian, Equifax &amp; CRIF High Mark updated by MyscoreIndia
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select
              className="h-9 w-44 text-xs"
              value={bureauFilter}
              onChange={(e) => setBureauFilter(e.target.value)}
            >
              <option value="all">All 4 Bureaus</option>
              {BUREAUS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
            <Input
              type="date"
              className="h-9 w-40 text-xs"
              value={bureauDateFilter}
              onChange={(e) => setBureauDateFilter(e.target.value)}
            />
            {bureauDateFilter && (
              <Button size="sm" variant="ghost" onClick={() => setBureauDateFilter('')}>
                Clear Date
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => onNavigate('disputes')}>
              All Disputes
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {latestBureauDisputeByBureau.map(({ bureau, latest }) => (
              <div
                key={bureau}
                className="rounded-xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{bureau}</span>
                  <span className="font-mono text-[11px] text-blue-700">
                    {latest ? formatDate(latest.statusDate) : '—'}
                  </span>
                </div>
                {latest ? (
                  <>
                    <StatusText status={latest.disputeStatus} />
                    <p className="text-[11px] text-slate-600 line-clamp-2">{latest.remarks}</p>
                    {latest.referenceNumber && (
                      <p className="font-mono text-[10px] text-indigo-700 truncate">
                        Ref: {latest.referenceNumber}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500">No updates logged yet.</p>
                )}
              </div>
            ))}
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Credit Bureau</Th>
                  <Th>Dispute Status</Th>
                  <Th>Reference No.</Th>
                  <Th>Advisor Remarks</Th>
                </tr>
              </thead>
              <tbody>
                {visibleBureauUpdates.slice(0, 12).map((u) => (
                  <tr key={u.id}>
                    <Td className="font-mono text-xs font-semibold whitespace-nowrap">
                      {formatDate(u.statusDate)}
                    </Td>
                    <Td className="text-xs font-semibold text-blue-900 whitespace-nowrap">
                      {u.bureauName}
                    </Td>
                    <Td><StatusText status={u.disputeStatus} /></Td>
                    <Td className="font-mono text-xs">{u.referenceNumber || '—'}</Td>
                    <Td className="text-xs text-slate-700">{u.remarks}</Td>
                  </tr>
                ))}
                {visibleBureauUpdates.length === 0 && (
                  <tr>
                    <Td colSpan={5 as any} className="text-center py-6 text-xs text-slate-500">
                      No daily 4-bureau dispute updates recorded yet.
                    </Td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Document Center + Checklist & Pro Tips */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card accent="indigo" className="lg:col-span-8">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Document Center</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                View and manage documents uploaded by you and your MyscoreIndia Credit Advisor
              </p>
            </div>
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="w-3.5 h-3.5" /> Upload
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="inline-flex p-1 bg-indigo-50/80 rounded-lg border border-indigo-200/70">
              <button
                type="button"
                onClick={() => setDocTab('customer')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  docTab === 'customer'
                    ? 'bg-gradient-to-r from-indigo-700 to-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-indigo-900'
                }`}
              >
                Uploaded by You ({uploadedByYou.length})
              </button>
              <button
                type="button"
                onClick={() => setDocTab('advisor')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  docTab === 'advisor'
                    ? 'bg-gradient-to-r from-emerald-700 to-teal-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-emerald-900'
                }`}
              >
                Uploaded by Advisor ({uploadedByAdvisor.length})
              </button>
            </div>

            {visibleDocs.length ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleDocs.map((d) => (
                  <div
                    key={d.id}
                    className="border border-slate-200 rounded-xl p-4 bg-gradient-to-br from-white to-slate-50/70 flex flex-col justify-between gap-3 hover:border-indigo-300 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-rose-50 text-rose-600 shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{d.title}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {d.fileName || d.documentType}
                          </p>
                        </div>
                      </div>
                      <StatusText
                        status={
                          d.verificationStatus === 'verified'
                            ? 'Approved'
                            : d.verificationStatus === 'pending'
                            ? 'Reviewing'
                            : d.verificationStatus
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <span className="text-[11px] font-mono text-slate-400">
                        {formatDate(tsToIso(d.createdAt))}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openFile(d.storagePath)}
                        disabled={
                          !d.storagePath || (!d.allowCustomerDownload && d.uploadedByRole !== 'customer')
                        }
                      >
                        <Eye className="w-3.5 h-3.5 text-indigo-700" />
                        <span>View</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border border-dashed border-indigo-200 rounded-xl p-8 text-center text-xs text-slate-500 space-y-2 bg-indigo-50/20">
                <p>No documents in this folder yet.</p>
                {docTab === 'customer' && (
                  <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
                    Upload First Document
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="lg:col-span-4 space-y-4">
          <Card accent="emerald">
            <CardHeader>
              <CardTitle>Document Checklist</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {checklistItems.map((item) => {
                const matched = documents.some((d) => item.types.includes(d.documentType));
                return (
                  <div key={item.label} className="flex items-center gap-2.5 text-xs">
                    {matched ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <span className={matched ? 'text-emerald-900 font-semibold' : 'text-slate-600'}>
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card accent="amber" className="bg-amber-50/40">
            <CardHeader>
              <CardTitle>Pro Tips &amp; Advisory Notice</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-700 leading-relaxed space-y-2">
              <p>
                • Ensure uploaded bank statements, NOCs, and credit report PDFs are clear and
                readable.
              </p>
              <p>
                • MyscoreIndia conducts manual internal reviews only — licensed credit bureaus
                independently govern score updates and dispute resolution.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Upload Document Dialog */}
      <Dialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload Document to Secure Vault"
        subtitle="Encrypted Firebase Storage upload"
      >
        <form onSubmit={handleUploadDocument} className="space-y-4">
          <div>
            <Label>Document Category *</Label>
            <Select value={docType} onChange={(e) => setDocType(e.target.value)}>
              <option value="Proof of ID">Proof of ID (Aadhaar / Passport)</option>
              <option value="PAN Card">PAN Card</option>
              <option value="Credit Report PDF">Credit Report PDF</option>
              <option value="NOC / Settlement Letter">NOC / Settlement Letter</option>
              <option value="Bank Statement">Bank Statement</option>
              <option value="Other Supporting Document">Other Supporting Document</option>
            </Select>
          </div>
          <div>
            <Label>Document Title *</Label>
            <Input
              required
              placeholder="e.g. HDFC Closed Loan NOC"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
            />
          </div>
          <div>
            <Label>Select PDF / Image (Max 15 MB) *</Label>
            <Input
              required
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={uploading}>
              {uploading ? 'Uploading...' : 'Upload Securely'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function ProfileAndSecurityView() {
  const { user, notify, refreshProfile } = useAuth();
  const [profile, setProfile] = useState<any>(null);
  const [mobile, setMobile] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user?.uid) return;
    if (user.role === 'customer' && user.customerId) {
      getDocumentById('customers', user.customerId).then((c) => {
        if (c) {
          setProfile(c);
          setMobile((c as any).mobile || '');
          setWhatsappNumber((c as any).whatsappNumber || '');
          setCity((c as any).city || '');
          setAddress((c as any).address || '');
        }
      });
    } else if (user.role === 'partner' && user.partnerId) {
      getDocumentById('partners', user.partnerId).then((p) => {
        if (p) {
          setProfile(p);
          setMobile((p as any).mobile || '');
          setWhatsappNumber((p as any).whatsappNumber || '');
          setAddress((p as any).businessAddress || '');
          setIfscCode((p as any).ifscCode || '');
        }
      });
    }
  }, [user?.uid, user?.role, user?.customerId, user?.partnerId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      if (user?.role === 'customer' && user.customerId) {
        await updateRecord('customers', user.customerId, {
          mobile: clampStr(mobile, 20),
          whatsappNumber: clampStr(whatsappNumber || mobile, 20),
          city: clampStr(city, 80),
          address: clampStr(address, 300),
        });
      } else if (user?.role === 'partner' && user.partnerId) {
        const kyc = await secureServerPost<{
          bankAccountMasked: string;
          ifscCode: string;
          mobile: string;
        }>('/api/secure/validate-kyc', {
          mobile,
          ifscCode,
          bankAccountNumber: bankAccountNumber || undefined,
        });
        await updateRecord('partners', user.partnerId, {
          mobile: clampStr(kyc.mobile || mobile, 20),
          whatsappNumber: clampStr(whatsappNumber || mobile, 20),
          businessAddress: clampStr(address, 300),
          ifscCode: clampStr(kyc.ifscCode, 16),
          bankAccountMasked: clampStr(
            kyc.bankAccountMasked || profile.bankAccountMasked || '',
            32
          ),
        });
        setBankAccountNumber('');
      }
      await refreshProfile();
      notify('Profile updated in Firestore.');
    } catch (err: any) {
      notify(err.message || 'Could not update profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    try {
      await updatePassword(auth.currentUser, newPassword);
      setNewPassword('');
      await appendAuditLog({
        action: 'PASSWORD_UPDATED',
        entityType: 'auth',
        entityId: auth.currentUser.uid,
        userRole: user?.role || 'customer',
      });
      notify('Firebase password updated.');
    } catch (err: any) {
      if (err?.code === 'auth/requires-recent-login') {
        await sendPasswordResetEmail(auth, auth.currentUser.email || '').catch(() => {});
        notify(
          'For security, a Firebase password reset link has been sent to your email address.'
        );
      } else {
        notify(err.message || 'Password update failed.', 'error');
      }
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Card accent="blue">
        <CardHeader>
          <CardTitle>Account &amp; KYC Profile</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
            <div>
              <p className="text-xs text-slate-500">Full Name</p>
              <p className="font-semibold text-slate-900">{user?.fullName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Email</p>
              <p className="font-medium text-slate-900 truncate">{user?.email}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Portal Role</p>
              <p className="font-semibold text-indigo-700 uppercase">{user?.role}</p>
            </div>
            {profile && (
              <div>
                <p className="text-xs text-slate-500">Profile ID</p>
                <p className="font-mono font-semibold text-blue-900">
                  {profile.customerCode || profile.partnerCode}
                </p>
              </div>
            )}
          </div>

          {profile && (
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Mobile Number</Label>
                  <Input required value={mobile} onChange={(e) => setMobile(e.target.value)} />
                </div>
                <div>
                  <Label>WhatsApp Number</Label>
                  <Input value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} />
                </div>
              </div>
              {user?.role === 'customer' && (
                <div>
                  <Label>City</Label>
                  <Input value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
              )}
              <div>
                <Label>{user?.role === 'partner' ? 'Business Address' : 'Address'}</Label>
                <Input value={address} onChange={(e) => setAddress(e.target.value)} />
              </div>
              {user?.role === 'partner' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-100">
                  <div>
                    <Label>Payout Bank IFSC</Label>
                    <Input
                      placeholder="e.g. SBIN0001234"
                      value={ifscCode}
                      onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div>
                    <Label>
                      Update Bank Account ({profile.bankAccountMasked || 'Not on file'})
                    </Label>
                    <Input
                      placeholder="Enter new account number to mask & save"
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                    />
                  </div>
                </div>
              )}
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Contact Details'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card accent="emerald">
        <CardHeader>
          <CardTitle>Firebase Security &amp; Password</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>
              Your session is protected by verified Firebase Authentication and role-isolated
              Firestore security rules.
            </span>
          </div>
          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div>
              <Label>Set / Update Portal Password (minimum 8 characters)</Label>
              <Input
                required
                minLength={8}
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <Button type="submit" variant="emerald">
              Update Password
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
