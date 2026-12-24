import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Legend,
} from 'recharts';
import {
  Users,
  Handshake,
  Scale,
  IndianRupee,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Clock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { listCollection, tsToIso } from '../../lib/crmStore.ts';
import { formatDate, formatINR } from '../../lib/utils.ts';
import {
  type AccentTone,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusText,
} from '../ui/primitives.tsx';
import type { NavTab } from '../layout/CrmShell.tsx';

const DONUT_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#E11D48', '#0EA5E9', '#6366F1'];
const STAGE_BAR_COLORS = ['#0EA5E9', '#6366F1', '#F59E0B', '#E11D48', '#10B981'];

function inRange(isoStr: string, range: 'daily' | 'weekly' | 'monthly' | 'yearly'): boolean {
  if (!isoStr) return true;
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return true;
  const now = Date.now();
  const diffDays = (now - dt.getTime()) / (1000 * 60 * 60 * 24);
  if (range === 'daily') return diffDays <= 1.5;
  if (range === 'weekly') return diffDays <= 7;
  if (range === 'monthly') return diffDays <= 31;
  return diffDays <= 366;
}

export function AdminDashboardView({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { user } = useAuth();
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [showAllMetrics, setShowAllMetrics] = useState(false);
  const [loading, setLoading] = useState(true);

  const [customers, setCustomers] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [analyses, setAnalyses] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setLoading(true);
      try {
        const isAdmin = user?.role === 'admin';
        const [
          custRows,
          ptrRows,
          empRows,
          leadRows,
          repRows,
          anaRows,
          dispRows,
          docRows,
          payRows,
          comRows,
          subRows,
          taskRows,
          audRows,
        ] = await Promise.all([
          listCollection('customers'),
          listCollection('partners'),
          listCollection('employees'),
          listCollection('leads'),
          listCollection('credit_reports'),
          listCollection('report_analyses'),
          listCollection('disputes'),
          listCollection('customer_documents'),
          listCollection('payments'),
          listCollection('partner_commissions'),
          listCollection('subscriptions'),
          listCollection('tasks'),
          isAdmin ? listCollection('audit_logs').catch(() => []) : Promise.resolve([]),
        ]);
        if (!active) return;
        setCustomers(custRows);
        setPartners(ptrRows);
        setEmployees(empRows);
        setLeads(leadRows);
        setReports(repRows);
        setAnalyses(anaRows);
        setDisputes(dispRows);
        setDocuments(docRows);
        setPayments(payRows);
        setCommissions(comRows);
        setSubscriptions(subRows);
        setTasks(taskRows);
        setAuditLogs(
          [...audRows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)))
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAll();
    return () => {
      active = false;
    };
  }, [user?.role]);

  const analytics = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);

    const verifiedPayments = payments.filter((p) => p.verificationStatus === 'verified');
    const periodPayments = verifiedPayments.filter((p) =>
      inRange(p.paymentDate || tsToIso(p.createdAt), range)
    );

    const totalRevenue = verifiedPayments.reduce((s, p) => s + Number(p.totalAmount || 0), 0);
    const periodRevenue = periodPayments.reduce((s, p) => s + Number(p.totalAmount || 0), 0);
    const pendingPayments = payments
      .filter((p) => p.verificationStatus === 'pending')
      .reduce((s, p) => s + Number(p.totalAmount || 0), 0);
    const commissionPayable = commissions
      .filter((c) => c.status === 'pending' || c.status === 'approved')
      .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);

    const activePartners = partners.filter((p) => p.partnerStatus === 'active').length;
    const newLeads = leads.filter((l) => l.status === 'New Lead').length;
    const convertedLeads = leads.filter((l) => l.status === 'Converted').length;
    const activeCases = customers.filter((c) =>
      ['active', 'in_analysis', 'dispute_in_progress'].includes(c.status)
    ).length;
    const completedCases = customers.filter((c) => c.status === 'completed').length;
    const pendingDocuments = documents.filter((d) => d.verificationStatus === 'pending').length;
    const reportsUnderAnalysis = analyses.filter((a) => a.status !== 'completed').length;
    const disputesInProgress = disputes.filter(
      (d) => !['Resolved', 'Closed - Verified', 'Rejected'].includes(d.status)
    ).length;
    const overdueFollowups = tasks.filter(
      (t) => t.status !== 'completed' && t.dueDate && t.dueDate < todayIso
    ).length;

    const sourceMap = new Map<string, number>();
    leads.forEach((l) => {
      const k = l.source || 'Direct';
      sourceMap.set(k, (sourceMap.get(k) || 0) + 1);
    });
    const leadSources = Array.from(sourceMap.entries()).map(([name, value]) => ({ name, value }));

    const stages = [
      'New Lead',
      'Contacted',
      'Package Shared',
      'Documents Pending',
      'Converted',
    ];
    const salesPipeline = stages.map((stage, idx) => ({
      stage,
      count: leads.filter((l) => l.status === stage).length,
      fill: STAGE_BAR_COLORS[idx % STAGE_BAR_COLORS.length],
    }));

    const monthBuckets = new Map<string, { period: string; leads: number; conversions: number }>();
    const getMonthKey = (iso: string) => {
      const d = iso ? new Date(iso) : new Date();
      return Number.isNaN(d.getTime())
        ? 'Current'
        : d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
    };
    leads.forEach((l) => {
      const k = getMonthKey(tsToIso(l.createdAt));
      const cur = monthBuckets.get(k) || { period: k, leads: 0, conversions: 0 };
      cur.leads += 1;
      if (l.status === 'Converted') cur.conversions += 1;
      monthBuckets.set(k, cur);
    });
    customers.forEach((c) => {
      const k = getMonthKey(c.registrationDate || tsToIso(c.createdAt));
      const cur = monthBuckets.get(k) || { period: k, leads: 0, conversions: 0 };
      cur.conversions += 1;
      monthBuckets.set(k, cur);
    });
    const monthlyPerf = Array.from(monthBuckets.values()).slice(-6);

    const taskStages = ['pending', 'in_progress', 'completed', 'cancelled'];
    const tasksDonut = taskStages
      .map((st) => ({
        name: st.replace('_', ' ').toUpperCase(),
        value: tasks.filter((t) => t.status === st).length,
      }))
      .filter((x) => x.value > 0);

    const pkgMap = new Map<string, { name: string; count: number; revenue: number }>();
    subscriptions.forEach((s) => {
      const name = s.packageName || s.packageId || 'Advisory Plan';
      const cur = pkgMap.get(name) || { name, count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += Number(s.totalAmount || 0);
      pkgMap.set(name, cur);
    });
    const packagePerf = Array.from(pkgMap.values()).sort((a, b) => b.revenue - a.revenue);

    return {
      totalCustomers: customers.length,
      activePartners,
      totalEmployees: employees.length,
      totalEnquiries: leads.length,
      newLeads,
      convertedLeads,
      activeCases,
      completedCases,
      pendingDocuments,
      reportsUnderAnalysis,
      disputesInProgress,
      overdueFollowups,
      totalRevenue,
      periodRevenue,
      pendingPayments,
      commissionPayable,
      totalReports: reports.length,
      leadSources,
      salesPipeline,
      monthlyPerf,
      tasksDonut,
      packagePerf,
    };
  }, [
    customers,
    partners,
    employees,
    leads,
    reports,
    analyses,
    disputes,
    documents,
    payments,
    commissions,
    subscriptions,
    tasks,
    range,
  ]);

  const topHighlights = [
    {
      label: 'Total Customers',
      value: analytics.totalCustomers,
      sub: `${analytics.activeCases} active advisory cases`,
      Icon: Users,
      tab: 'customers' as NavTab,
      topBar: 'from-[#0F2557] to-[#2563EB]',
      iconBg: 'bg-blue-100 text-blue-800',
      valueColor: 'text-blue-950',
    },
    {
      label: 'Active Partners',
      value: analytics.activePartners,
      sub: `${partners.length} total channel partners`,
      Icon: Handshake,
      tab: 'partners' as NavTab,
      topBar: 'from-teal-700 to-emerald-500',
      iconBg: 'bg-emerald-100 text-emerald-700',
      valueColor: 'text-emerald-900',
    },
    {
      label: 'Disputes In Progress',
      value: analytics.disputesInProgress,
      sub: `${analytics.reportsUnderAnalysis} reports under analysis`,
      Icon: Scale,
      tab: 'disputes' as NavTab,
      topBar: 'from-rose-600 to-orange-500',
      iconBg: 'bg-rose-100 text-rose-700',
      valueColor: 'text-rose-900',
    },
    {
      label: 'Verified Revenue',
      value: formatINR(analytics.totalRevenue),
      sub: `${formatINR(analytics.periodRevenue)} (${range})`,
      Icon: IndianRupee,
      tab: 'payments' as NavTab,
      topBar: 'from-amber-600 to-yellow-500',
      iconBg: 'bg-amber-100 text-amber-700',
      valueColor: 'text-amber-900',
    },
  ];

  const metricTones: Array<{ bar: string; text: string }> = [
    { bar: 'bg-blue-600', text: 'text-blue-900' },
    { bar: 'bg-emerald-600', text: 'text-emerald-800' },
    { bar: 'bg-indigo-600', text: 'text-indigo-900' },
    { bar: 'bg-amber-500', text: 'text-amber-800' },
    { bar: 'bg-sky-500', text: 'text-sky-900' },
    { bar: 'bg-teal-600', text: 'text-teal-800' },
    { bar: 'bg-rose-600', text: 'text-rose-800' },
    { bar: 'bg-violet-600', text: 'text-violet-900' },
  ];

  const full16Metrics = [
    { label: 'Total Customers', value: analytics.totalCustomers, tab: 'customers' as NavTab },
    { label: 'Active Partners', value: analytics.activePartners, tab: 'partners' as NavTab },
    { label: 'Total Employees', value: analytics.totalEmployees, tab: 'employees' as NavTab },
    { label: 'Total Enquiries', value: analytics.totalEnquiries, tab: 'leads' as NavTab },
    { label: 'New Leads', value: analytics.newLeads, tab: 'leads' as NavTab },
    { label: 'Converted Leads', value: analytics.convertedLeads, tab: 'leads' as NavTab },
    { label: 'Active Cases', value: analytics.activeCases, tab: 'customers' as NavTab },
    { label: 'Pending Documents', value: analytics.pendingDocuments, tab: 'documents' as NavTab },
    { label: 'Reports Under Analysis', value: analytics.reportsUnderAnalysis, tab: 'analysis' as NavTab },
    { label: 'Disputes In Progress', value: analytics.disputesInProgress, tab: 'disputes' as NavTab },
    { label: 'Completed Cases', value: analytics.completedCases, tab: 'customers' as NavTab },
    { label: 'Overdue Follow-ups', value: analytics.overdueFollowups, tab: 'tasks' as NavTab },
    { label: 'Total Revenue', value: formatINR(analytics.totalRevenue), tab: 'payments' as NavTab },
    { label: `Period Revenue (${range})`, value: formatINR(analytics.periodRevenue), tab: 'payments' as NavTab },
    { label: 'Pending Payments', value: formatINR(analytics.pendingPayments), tab: 'payments' as NavTab },
    { label: 'Commission Payable', value: formatINR(analytics.commissionPayable), tab: 'commissions' as NavTab },
  ];

  const pendingTasksList = tasks
    .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
    .slice(0, 6);

  const cardAccents: AccentTone[] = ['blue', 'emerald', 'indigo', 'teal', 'amber', 'rose'];

  return (
    <div className="space-y-6">
      {/* Executive Header Banner */}
      <div className="rounded-xl overflow-hidden bg-gradient-to-r from-[#0A1C47] via-[#153684] to-[#1D4ED8] text-white shadow-md border border-blue-900/20">
        <div className="h-1 w-full spectrum-bar" />
        <div className="px-5 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Executive Operations Dashboard
            </h2>
            <p className="text-xs text-blue-100/85 mt-1">
              Live Firestore operations across leads, manual report audits, dispute workflows, and
              GST accounts
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center p-1 bg-white/10 border border-white/20 rounded-lg backdrop-blur-xs">
              {(
                [
                  { id: 'daily', label: '1D' },
                  { id: 'weekly', label: '1W' },
                  { id: 'monthly', label: '1M' },
                  { id: 'yearly', label: '1Y' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRange(r.id)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    range === r.id
                      ? 'bg-amber-400 text-slate-950 shadow-xs'
                      : 'text-blue-100 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              className="bg-white/95 text-slate-900 border-0 hover:bg-white"
              onClick={() => setShowAllMetrics((v) => !v)}
            >
              {showAllMetrics ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" /> Compact KPI View
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" /> All 16 Operational KPIs
                </>
              )}
            </Button>
            {user?.role === 'admin' && (
              <Button size="sm" variant="amber" onClick={() => onNavigate('settings')}>
                UAT Sandbox &amp; Settings
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Top 4 Highlight KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {topHighlights.map(({ label, value, sub, Icon, tab, topBar, iconBg, valueColor }) => (
          <button
            key={label}
            type="button"
            onClick={() => onNavigate(tab)}
            className="text-left bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-xs hover:shadow-md hover:border-blue-300 transition-all cursor-pointer group"
          >
            <div className={`h-1 w-full bg-gradient-to-r ${topBar}`} />
            <div className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">{label}</p>
                <p
                  className={`font-mono tabular-nums text-2xl font-bold mt-1.5 truncate ${valueColor}`}
                >
                  {loading ? '—' : value}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 truncate">{sub}</p>
              </div>
              <div className={`p-2.5 rounded-lg shrink-0 ${iconBg} group-hover:scale-105 transition-transform`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Expandable 16-Metric Grid */}
      {showAllMetrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {full16Metrics.map((m, idx) => {
            const tone = metricTones[idx % metricTones.length];
            return (
              <button
                key={m.label}
                type="button"
                onClick={() => onNavigate(m.tab)}
                className="text-left bg-white border border-slate-200/90 rounded-xl overflow-hidden hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer"
              >
                <div className={`h-1 w-full ${tone.bar}`} />
                <div className="p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500 truncate">{m.label}</p>
                  <p className={`font-mono tabular-nums text-lg font-bold mt-1 truncate ${tone.text}`}>
                    {loading ? '—' : m.value}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Middle Row: Lead Source Overview Donut + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card accent="blue" className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Lead Source Overview</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('leads')}>
              Leads <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="h-72">
            {analytics.leadSources.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.leadSources}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {analytics.leadSources.map((_, i) => (
                      <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-xs text-slate-500 gap-2">
                <span>No leads recorded yet.</span>
                <Button size="sm" variant="outline" onClick={() => onNavigate('leads')}>
                  Create First Lead
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card accent="indigo" className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent Activity &amp; Audit Feed</CardTitle>
            {user?.role === 'admin' && (
              <Button size="sm" variant="ghost" onClick={() => onNavigate('settings')}>
                Full Audit Logs
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {auditLogs.length ? (
              <div className="divide-y divide-slate-100">
                {auditLogs.slice(0, 6).map((a, idx) => (
                  <div
                    key={a.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 text-xs hover:bg-blue-50/35 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className="w-2 h-2 rounded-sm mt-1.5 shrink-0"
                        style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{a.action}</p>
                        <p className="text-slate-500 truncate">
                          {a.summary || `${a.entityType} (${a.entityId || 'record'})`} ·{' '}
                          {a.userEmail || 'Staff'}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-slate-400 shrink-0">
                      {formatDate(tsToIso(a.createdAt))}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">
                Operational events will appear here automatically as your team updates leads, credit
                reports, and payments.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Analytics Row: Sales Pipeline + Monthly Performance + Tasks Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card accent={cardAccents[3]} className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Sales Pipeline</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {leads.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.salesPipeline} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis dataKey="stage" type="category" width={115} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]}>
                    {analytics.salesPipeline.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                No lead stages populated yet.
              </div>
            )}
          </CardContent>
        </Card>

        <Card accent={cardAccents[1]} className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Monthly Performance (Leads vs Conversions)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {analytics.monthlyPerf.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={analytics.monthlyPerf}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line
                    type="monotone"
                    dataKey="leads"
                    name="Enquiries"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#2563EB' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="conversions"
                    name="Conversions"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#10B981' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Activity chart populates as leads and customers are registered.
              </div>
            )}
          </CardContent>
        </Card>

        <Card accent={cardAccents[4]} className="lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Tasks Overview</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('tasks')}>
              All
            </Button>
          </CardHeader>
          <CardContent className="h-64">
            {analytics.tasksDonut.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.tasksDonut}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={42}
                    outerRadius={70}
                    paddingAngle={2}
                  >
                    {analytics.tasksDonut.map((_, i) => (
                      <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                No tasks assigned yet.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Operational Lists: Pending Tasks & Service Package Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card accent="rose">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Pending Tasks &amp; Follow-up Alerts</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('tasks')}>
              Open Task Queue
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {pendingTasksList.length ? (
              <div className="divide-y divide-slate-100">
                {pendingTasksList.map((t) => (
                  <div
                    key={t.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-rose-50/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{t.title}</p>
                      <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>
                          {t.category} · Due <span className="font-mono">{t.dueDate}</span>
                        </span>
                      </p>
                    </div>
                    <StatusText status={t.priority} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-5 text-xs text-slate-500">No pending follow-up tasks.</p>
            )}
          </CardContent>
        </Card>

        <Card accent="emerald">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Service Package Performance</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('packages')}>
              Manage Plans
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {analytics.packagePerf.length ? (
              <div className="divide-y divide-slate-100">
                {analytics.packagePerf.slice(0, 6).map((p, idx) => (
                  <div
                    key={p.name}
                    className="px-5 py-3 flex items-center justify-between text-xs hover:bg-emerald-50/35 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                      />
                      <div>
                        <p className="font-semibold text-slate-900">{p.name}</p>
                        <p className="text-slate-500 font-mono tabular-nums">
                          {p.count} enrollments
                        </p>
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-emerald-700">
                      {formatINR(p.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-5 text-xs text-slate-500">No package subscriptions assigned yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
