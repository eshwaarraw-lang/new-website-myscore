import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  creditReports,
  customerDocuments,
  customerProfiles,
  customerSubscriptions,
  disputes,
  employeeProfiles,
  leads,
  partnerCommissions,
  partnerProfiles,
  payments,
  reportAnalysis,
  servicePackages,
  tasks,
} from '../db/schema.ts';
import { AuthRequest, requireAuth, requireRole } from '../middleware/auth.ts';

const router = Router();

function getCutoffDate(range: string): Date {
  const now = new Date();
  const d = new Date(now);
  if (range === 'daily') {
    d.setDate(now.getDate() - 1);
  } else if (range === 'weekly') {
    d.setDate(now.getDate() - 7);
  } else if (range === 'yearly') {
    d.setFullYear(now.getFullYear() - 1);
  } else {
    d.setMonth(now.getMonth() - 1);
  }
  return d;
}

router.get('/admin', requireAuth, requireRole('admin', 'employee'), async (req: AuthRequest, res) => {
  try {
    const range = String(req.query.range || 'monthly');
    const cutoff = getCutoffDate(range);
    const todayStr = new Date().toISOString().slice(0, 10);

    const [
      allCustomers,
      allPartners,
      allEmployees,
      allLeads,
      allDocs,
      allReports,
      allAnalyses,
      allDisputes,
      allPayments,
      allCommissions,
      allTasks,
      allSubs,
      allPackages,
      recentAudits,
    ] = await Promise.all([
      db.select().from(customerProfiles),
      db.select().from(partnerProfiles),
      db.select().from(employeeProfiles),
      db.select().from(leads),
      db.select().from(customerDocuments),
      db.select().from(creditReports),
      db.select().from(reportAnalysis),
      db.select().from(disputes),
      db.select().from(payments),
      db.select().from(partnerCommissions),
      db.select().from(tasks),
      db.select().from(customerSubscriptions),
      db.select().from(servicePackages),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(12),
    ]);

    const activePartners = allPartners.filter((p) => p.partnerStatus === 'active');
    const newLeads = allLeads.filter((l) => l.status === 'New Lead');
    const convertedCustomers = allLeads.filter((l) => l.status === 'Converted' || l.convertedCustomerId);
    const activeCases = allCustomers.filter((c) =>
      ['active', 'in_analysis', 'dispute_in_progress'].includes(c.status)
    );
    const pendingDocs = allDocs.filter((d) => d.verificationStatus === 'pending');
    const reportsUnderAnalysis = allAnalyses.filter((a) => ['draft', 'in_review'].includes(a.status));
    const disputesInProgress = allDisputes.filter((d) =>
      ['Pending Approval', 'Approved', 'Ready for Submission', 'Submitted by Customer / Authorized Representative', 'Under Review', 'Response Received'].includes(d.status)
    );
    const completedCases = allCustomers.filter((c) => c.status === 'completed');
    const overdueTasks = allTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && t.dueDate < todayStr);

    const verifiedPayments = allPayments.filter((p) => p.verificationStatus === 'verified');
    const pendingPayments = allPayments.filter((p) => p.verificationStatus === 'pending');

    const totalRevenue = verifiedPayments.reduce((acc, p) => acc + Number(p.totalAmount || 0), 0);
    const rangeRevenue = verifiedPayments
      .filter((p) => p.createdAt >= cutoff)
      .reduce((acc, p) => acc + Number(p.totalAmount || 0), 0);
    const pendingPaymentAmount = pendingPayments.reduce((acc, p) => acc + Number(p.totalAmount || 0), 0);
    const partnerCommissionPayable = allCommissions
      .filter((c) => c.status === 'pending' || c.status === 'approved')
      .reduce((acc, c) => acc + Number(c.commissionAmount || 0), 0);

    // Revenue chart grouped by paymentDate (last 8 dates or buckets)
    const revMap = new Map<string, number>();
    for (const p of verifiedPayments) {
      const key = p.paymentDate ? p.paymentDate.slice(0, 7) : 'Unknown';
      revMap.set(key, (revMap.get(key) || 0) + Number(p.totalAmount || 0));
    }
    const revenueChart = Array.from(revMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, amount]) => ({ period, amount: Math.round(amount) }));

    // Customer Acquisition chart
    const acqMap = new Map<string, number>();
    for (const c of allCustomers) {
      const key = c.registrationDate ? c.registrationDate.slice(0, 7) : 'Unknown';
      acqMap.set(key, (acqMap.get(key) || 0) + 1);
    }
    const acquisitionChart = Array.from(acqMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, customers]) => ({ period, customers }));

    // Partner Performance chart
    const partnerPerf = activePartners.map((p) => {
      const custCount = allCustomers.filter((c) => c.assignedPartnerId === p.id).length;
      const commTotal = allCommissions
        .filter((c) => c.partnerId === p.id)
        .reduce((sum, c) => sum + Number(c.commissionAmount || 0), 0);
      return {
        name: p.firmName.slice(0, 18),
        customers: custCount,
        commission: Math.round(commTotal),
      };
    });

    // Case Status Distribution
    const statusMap = new Map<string, number>();
    for (const c of allCustomers) {
      statusMap.set(c.status, (statusMap.get(c.status) || 0) + 1);
    }
    const caseStatusDistribution = Array.from(statusMap.entries()).map(([status, value]) => ({
      status,
      value,
    }));

    // Package Performance
    const pkgMap = new Map<number, { name: string; count: number; revenue: number }>();
    for (const pkg of allPackages) {
      pkgMap.set(pkg.id, { name: pkg.name.split('—')[0].trim(), count: 0, revenue: 0 });
    }
    for (const sub of allSubs) {
      const entry = pkgMap.get(sub.packageId);
      if (entry) {
        entry.count += 1;
        entry.revenue += Number(sub.totalAmount || 0);
      }
    }
    const packagePerformance = Array.from(pkgMap.values()).filter((x) => x.count > 0);

    const pendingTaskAlerts = allTasks
      .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
      .slice(0, 8);

    res.json({
      range,
      metrics: {
        totalCustomers: allCustomers.length,
        totalActivePartners: activePartners.length,
        totalEmployees: allEmployees.length,
        totalEnquiries: allLeads.length,
        newLeads: newLeads.length,
        convertedCustomers: convertedCustomers.length,
        activeCases: activeCases.length,
        pendingDocuments: pendingDocs.length,
        reportsUnderAnalysis: reportsUnderAnalysis.length,
        disputesInProgress: disputesInProgress.length,
        completedCases: completedCases.length,
        overdueFollowups: overdueTasks.length,
        totalRevenue: Math.round(totalRevenue),
        monthlyRevenue: Math.round(rangeRevenue),
        pendingPayments: Math.round(pendingPaymentAmount),
        partnerCommissionPayable: Math.round(partnerCommissionPayable),
        totalCreditReports: allReports.length,
      },
      charts: {
        revenueChart,
        acquisitionChart,
        partnerPerf,
        caseStatusDistribution,
        packagePerformance,
      },
      recentActivities: recentAudits,
      pendingTasks: pendingTaskAlerts,
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ error: 'Failed to load admin dashboard metrics' });
  }
});

router.get('/partner', requireAuth, requireRole('partner'), async (req: AuthRequest, res) => {
  try {
    const partnerId = req.auth!.partnerId;
    if (!partnerId) {
      return res.status(404).json({ error: 'Partner profile not found' });
    }

    const [partner] = await db.select().from(partnerProfiles).where(eq(partnerProfiles.id, partnerId)).limit(1);
    const myCustomers = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.assignedPartnerId, partnerId));
    const myLeads = await db.select().from(leads).where(eq(leads.assignedPartnerId, partnerId));
    const mySubs = await db
      .select()
      .from(customerSubscriptions)
      .where(eq(customerSubscriptions.assignedPartnerId, partnerId));
    const myCommissions = await db
      .select()
      .from(partnerCommissions)
      .where(eq(partnerCommissions.partnerId, partnerId));

    const earned = myCommissions.reduce((acc, c) => acc + Number(c.commissionAmount || 0), 0);
    const pending = myCommissions
      .filter((c) => c.status === 'pending' || c.status === 'approved')
      .reduce((acc, c) => acc + Number(c.commissionAmount || 0), 0);
    const paid = myCommissions
      .filter((c) => c.status === 'paid')
      .reduce((acc, c) => acc + Number(c.commissionAmount || 0), 0);

    res.json({
      partner,
      metrics: {
        totalCustomers: myCustomers.length,
        activeCases: myCustomers.filter((c) => c.status !== 'completed' && c.status !== 'inactive').length,
        completedCases: myCustomers.filter((c) => c.status === 'completed').length,
        totalLeads: myLeads.length,
        activeSubscriptions: mySubs.filter((s) => s.serviceStatus === 'active').length,
        commissionEarned: Math.round(earned),
        commissionPending: Math.round(pending),
        commissionPaid: Math.round(paid),
      },
      recentCustomers: myCustomers.slice(0, 8),
      commissions: myCommissions,
    });
  } catch (error) {
    console.error('Partner dashboard error:', error);
    res.status(500).json({ error: 'Failed to load partner dashboard' });
  }
});

router.get('/customer', requireAuth, requireRole('customer'), async (req: AuthRequest, res) => {
  try {
    const customerId = req.auth!.customerId;
    if (!customerId) {
      return res.status(404).json({ error: 'Customer profile not found' });
    }

    const [customer] = await db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.id, customerId))
      .limit(1);
    const [subs, docs, reports, analyses, custDisputes, custPayments, custTasks] = await Promise.all([
      db.select().from(customerSubscriptions).where(eq(customerSubscriptions.customerId, customerId)),
      db.select().from(customerDocuments).where(eq(customerDocuments.customerId, customerId)),
      db.select().from(creditReports).where(eq(creditReports.customerId, customerId)),
      db.select().from(reportAnalysis).where(eq(reportAnalysis.customerId, customerId)),
      db.select().from(disputes).where(eq(disputes.customerId, customerId)),
      db.select().from(payments).where(eq(payments.customerId, customerId)),
      db.select().from(tasks).where(eq(tasks.customerId, customerId)),
    ]);

    const allPackages = await db.select().from(servicePackages);
    const activeSub = subs.find((s) => s.serviceStatus === 'active') || subs[0] || null;
    const activePkg = activeSub ? allPackages.find((p) => p.id === activeSub.packageId) : null;

    const latestAnalysis = analyses[analyses.length - 1] || null;
    const activeDisputes = custDisputes.filter((d) => d.status !== 'Resolved' && d.status !== 'Rejected');
    const pendingDocsCount = docs.filter((d) => d.verificationStatus === 'pending').length;
    const nextTask = custTasks.find((t) => t.status !== 'completed' && t.status !== 'cancelled');
    const latestPayment = custPayments[custPayments.length - 1] || null;

    res.json({
      customer: {
        ...customer,
        panNumber: customer?.panNumber ? `${customer.panNumber.slice(0, 2)}****${customer.panNumber.slice(-2)}` : null,
      },
      cards: {
        customerIdCode: customer?.customerCode || '—',
        activePackage: activePkg?.name || 'No Active Plan',
        packageExpiry: activeSub?.expiryDate || '—',
        serviceStatus: customer?.status || 'active',
        paymentStatus: activeSub?.paymentStatus || latestPayment?.verificationStatus || 'pending',
        pendingDocuments: pendingDocsCount,
        latestReportAnalysis: latestAnalysis ? `${latestAnalysis.analysisCode} (${latestAnalysis.status})` : 'Pending Analysis',
        activeDisputes: activeDisputes.length,
        nextFollowupDate: nextTask?.dueDate || 'No Upcoming Follow-up',
      },
      counts: {
        reports: reports.length,
        analyses: analyses.length,
        disputes: custDisputes.length,
        documents: docs.length,
        payments: custPayments.length,
      },
    });
  } catch (error) {
    console.error('Customer dashboard error:', error);
    res.status(500).json({ error: 'Failed to load customer dashboard' });
  }
});

export default router;
