import React, { useEffect, useState } from 'react';
import { Check, Download, FileText, Plus } from 'lucide-react';
import { doc, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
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
import { exportInvoicePDF, exportRowsToCSV, exportRowsToPDF } from '../../lib/exporters.ts';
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

// ==================== PACKAGES & SUBSCRIPTIONS VIEW ====================

export function PackagesView() {
  const { user, notify } = useAuth();
  const [packages, setPackages] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [pkgModal, setPkgModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);

  const [pkgForm, setPkgForm] = useState({
    name: '',
    category: 'Individual',
    bureausCovered: 'Single Bureau',
    basePrice: '3800',
    gstPercent: '18',
    validityDays: '90',
    validityLabel: '3 Months',
    defaultCommissionPercent: '15',
    cashbackGuarantee: false,
    featuresText: '',
  });

  const [assignForm, setAssignForm] = useState({
    customerId: '',
    packageId: '',
    discountAmount: '0',
    startDate: new Date().toISOString().slice(0, 10),
  });

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const subConstraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('customerId', '==', user.customerId || user.uid)];

      const [pkgs, subs] = await Promise.all([
        listCollection('service_packages', [where('isActive', '==', true)]),
        listCollection('subscriptions', subConstraints),
      ]);
      setPackages([...pkgs].sort((a, b) => Number(a.basePrice) - Number(b.basePrice)));
      setSubscriptions([...subs].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));

      if (user.role !== 'customer') {
        const custConstraints = isStaff ? [] : [where('partnerUid', '==', user.uid)];
        const custs = await listCollection('customers', custConstraints).catch(() => []);
        setCustomers(custs);
      }
    } catch (e: any) {
      notify(e.message || 'Could not load packages', 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role, user?.customerId]);

  const custMap = new Map(customers.map((c) => [c.id, c]));
  const pkgMap = new Map(packages.map((p) => [p.id, p]));

  const handleCreatePkg = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const id = cleanId('PKG');
      const packageCode = `PLAN-${Math.floor(100 + Math.random() * 899)}`;
      await createRecord('service_packages', id, {
        packageCode,
        name: clampStr(pkgForm.name, 120),
        category: clampStr(pkgForm.category, 64),
        bureausCovered: clampStr(pkgForm.bureausCovered, 80),
        basePrice: Number(pkgForm.basePrice || 0),
        gstPercent: Number(pkgForm.gstPercent || 18),
        validityDays: Number(pkgForm.validityDays || 30),
        validityLabel: clampStr(pkgForm.validityLabel, 64),
        defaultCommissionPercent: Number(pkgForm.defaultCommissionPercent || 15),
        cashbackGuarantee: Boolean(pkgForm.cashbackGuarantee),
        features: pkgForm.featuresText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 25),
        isActive: true,
      });
      notify('Service package created.');
      setPkgModal(false);
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const cust = custMap.get(assignForm.customerId);
    const pkg = pkgMap.get(assignForm.packageId);
    if (!cust || !pkg) {
      notify('Select valid customer and package.', 'error');
      return;
    }

    try {
      const calc = await secureServerPost<{
        packageAmount: number;
        discountAmount: number;
        gstAmount: number;
        totalAmount: number;
        startDate: string;
        expiryDate: string;
      }>('/api/secure/calculate-subscription', {
        packageId: pkg.id,
        basePrice: pkg.basePrice,
        gstPercent: pkg.gstPercent,
        validityDays: pkg.validityDays,
        discountAmount: Number(assignForm.discountAmount || 0),
        startDate: assignForm.startDate,
      });

      const id = cleanId('SUB');
      const subscriptionCode = `MSI-SUB-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('subscriptions', id, {
        subscriptionCode,
        customerId: cust.id,
        customerUid: clampStr(cust.ownerUid || '', 128),
        partnerUid: clampStr(cust.partnerUid || '', 128),
        packageId: pkg.id,
        packageName: clampStr(pkg.name, 120),
        packageAmount: calc.packageAmount,
        discountAmount: calc.discountAmount,
        gstAmount: calc.gstAmount,
        totalAmount: calc.totalAmount,
        startDate: calc.startDate,
        expiryDate: calc.expiryDate,
        paymentStatus: 'pending',
        serviceStatus: 'active',
        createdByUid: user.uid,
        isDemo: false,
      });

      notify(`Package assigned (${subscriptionCode}).`);
      setAssignModal(false);
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {user?.role === 'customer'
              ? 'My Service Package & Advisory Plans'
              : 'Service Packages & Customer Subscriptions'}
          </h2>
          <p className="text-xs text-slate-500">
            Official Individual, Multi-Bureau, VIP &amp; CMR packages with GST and validity tracking
          </p>
        </div>
        <div className="flex gap-2">
          {user?.role !== 'customer' && (
            <Button variant="outline" onClick={() => setAssignModal(true)}>
              <Plus className="w-4 h-4" /> Assign Package
            </Button>
          )}
          {user?.role === 'admin' && (
            <Button onClick={() => setPkgModal(true)}>
              <Plus className="w-4 h-4" /> New Package
            </Button>
          )}
        </div>
      </div>

      {/* Packages Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {packages.map((pkg, idx) => {
          const cat = (pkg.category || '').toLowerCase();
          const tier =
            cat.includes('cmr') || idx >= 7
              ? { accent: 'amber' as const, label: 'text-amber-700', price: 'text-amber-900', check: 'text-amber-600' }
              : cat.includes('vip') || cat.includes('premium') || idx >= 5
              ? { accent: 'indigo' as const, label: 'text-indigo-700', price: 'text-indigo-900', check: 'text-indigo-600' }
              : cat.includes('multi') || idx >= 3
              ? { accent: 'emerald' as const, label: 'text-emerald-700', price: 'text-emerald-900', check: 'text-emerald-600' }
              : { accent: 'blue' as const, label: 'text-blue-700', price: 'text-blue-950', check: 'text-blue-700' };
          return (
            <Card key={pkg.id} accent={tier.accent} className="flex flex-col justify-between">
              <CardContent className="p-5 space-y-3">
                <div>
                  <p className={`text-xs font-semibold ${tier.label}`}>
                    {pkg.category} · {pkg.validityLabel}
                  </p>
                  <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                    {pkg.name}
                  </h3>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className={`font-mono tabular-nums text-2xl font-bold ${tier.price}`}>
                      {formatINR(pkg.basePrice)}
                    </span>
                    <span className="text-xs text-slate-500">+ {pkg.gstPercent}% GST</span>
                  </div>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-600 border-t border-slate-100 pt-3">
                  {(pkg.features || []).slice(0, 6).map((f: string, fIdx: number) => (
                    <li key={fIdx} className="flex items-start gap-2">
                      <Check className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${tier.check}`} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
              <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
                <span className={pkg.cashbackGuarantee ? 'text-emerald-700 font-semibold' : ''}>
                  {pkg.cashbackGuarantee ? '100% Cash Back Guarantee' : pkg.bureausCovered}
                </span>
                {user?.role !== 'customer' && (
                  <span className="font-mono font-semibold text-amber-700">
                    {pkg.defaultCommissionPercent}% Comm.
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Subscriptions Table */}
      <Card accent="blue">
        <CardHeader>
          <CardTitle>
            {user?.role === 'customer' ? 'My Active & Historical Packages' : 'Active & Historical Subscriptions'}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Subscription ID</Th>
                {user?.role !== 'customer' && <Th>Customer</Th>}
                <Th>Package</Th>
                <Th>Base / Discount / GST</Th>
                <Th>Total Payable</Th>
                <Th>Validity</Th>
                <Th>Payment</Th>
                <Th>Service</Th>
              </tr>
            </thead>
            <tbody>
              {subscriptions.map((s) => (
                <tr key={s.id}>
                  <Td className="font-mono text-xs font-semibold text-blue-900">{s.subscriptionCode}</Td>
                  {user?.role !== 'customer' && (
                    <Td className="text-xs font-medium">
                      {custMap.get(s.customerId)?.fullName || s.customerId}
                    </Td>
                  )}
                  <Td className="text-xs">{s.packageName || pkgMap.get(s.packageId)?.name || s.packageId}</Td>
                  <Td className="font-mono text-xs">
                    {formatINR(s.packageAmount)} / -{formatINR(s.discountAmount)} / +{formatINR(s.gstAmount)}
                  </Td>
                  <Td className="font-mono tabular-nums font-semibold">{formatINR(s.totalAmount)}</Td>
                  <Td className="font-mono text-xs">
                    {s.startDate} → {s.expiryDate}
                  </Td>
                  <Td><StatusText status={s.paymentStatus} /></Td>
                  <Td><StatusText status={s.serviceStatus} /></Td>
                </tr>
              ))}
              {subscriptions.length === 0 && (
                <tr>
                  <Td colSpan={8 as any} className="text-center py-8 text-xs text-slate-500">
                    No customer package subscriptions created yet.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* Assign Package Modal */}
      <Dialog open={assignModal} onClose={() => setAssignModal(false)} title="Assign Package to Customer">
        <form onSubmit={handleAssign} className="space-y-3">
          <div>
            <Label>Customer *</Label>
            <Select required value={assignForm.customerId} onChange={(e) => setAssignForm({ ...assignForm, customerId: e.target.value })}>
              <option value="">Select Customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.fullName} ({c.customerCode})</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Service Package *</Label>
            <Select required value={assignForm.packageId} onChange={(e) => setAssignForm({ ...assignForm, packageId: e.target.value })}>
              <option value="">Select Plan...</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>{p.name} — {formatINR(p.basePrice)} + GST</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Discount (INR)</Label>
              <Input type="number" min={0} value={assignForm.discountAmount} onChange={(e) => setAssignForm({ ...assignForm, discountAmount: e.target.value })} />
            </div>
            <div>
              <Label>Start Date</Label>
              <Input type="date" value={assignForm.startDate} onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAssignModal(false)}>Cancel</Button>
            <Button type="submit">Assign Package</Button>
          </div>
        </form>
      </Dialog>

      {/* Create Package Modal */}
      <Dialog open={pkgModal} onClose={() => setPkgModal(false)} title="Create Service Package">
        <form onSubmit={handleCreatePkg} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Package Name *</Label><Input required value={pkgForm.name} onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })} /></div>
            <div>
              <Label>Category</Label>
              <Select value={pkgForm.category} onChange={(e) => setPkgForm({ ...pkgForm, category: e.target.value })}>
                <option value="Individual">Individual</option>
                <option value="Multi-Bureau">Multi-Bureau</option>
                <option value="Premium VIP">Premium VIP</option>
                <option value="CMR">CMR</option>
              </Select>
            </div>
            <div><Label>Base Price (INR) *</Label><Input required type="number" value={pkgForm.basePrice} onChange={(e) => setPkgForm({ ...pkgForm, basePrice: e.target.value })} /></div>
            <div><Label>GST %</Label><Input type="number" value={pkgForm.gstPercent} onChange={(e) => setPkgForm({ ...pkgForm, gstPercent: e.target.value })} /></div>
            <div><Label>Validity Days</Label><Input type="number" value={pkgForm.validityDays} onChange={(e) => setPkgForm({ ...pkgForm, validityDays: e.target.value })} /></div>
            <div><Label>Validity Label</Label><Input value={pkgForm.validityLabel} onChange={(e) => setPkgForm({ ...pkgForm, validityLabel: e.target.value })} /></div>
            <div><Label>Default Commission %</Label><Input type="number" value={pkgForm.defaultCommissionPercent} onChange={(e) => setPkgForm({ ...pkgForm, defaultCommissionPercent: e.target.value })} /></div>
            <div><Label>Bureaus Covered</Label><Input value={pkgForm.bureausCovered} onChange={(e) => setPkgForm({ ...pkgForm, bureausCovered: e.target.value })} /></div>
          </div>
          <div>
            <Label>Features (one per line)</Label>
            <textarea
              className="w-full min-h-[84px] rounded-md border border-slate-200 p-2 text-xs"
              value={pkgForm.featuresText}
              onChange={(e) => setPkgForm({ ...pkgForm, featuresText: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPkgModal(false)}>Cancel</Button>
            <Button type="submit">Save Package</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// ==================== PAYMENTS, INVOICES & REFUNDS VIEW ====================

export function PaymentsInvoicesView({ invoicesOnly = false }: { invoicesOnly?: boolean }) {
  const { user, notify } = useAuth();
  const [payments, setPayments] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [payModal, setPayModal] = useState(false);
  const [refundModal, setRefundModal] = useState(false);
  const [busyId, setBusyId] = useState('');

  const [payForm, setPayForm] = useState({
    customerId: '',
    subscriptionId: '',
    amount: '',
    gstAmount: '',
    paymentMode: 'UPI',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  const [refundForm, setRefundForm] = useState({
    paymentId: '',
    customerId: '',
    refundAmount: '',
    reason: '100% Cash Back Guarantee / Service Refund',
  });

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const custKey = user.customerId || user.uid;
      const payConstraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('customerId', '==', custKey)];
      const invConstraints = isStaff ? [] : [where('customerId', '==', custKey)];

      const [pays, invs] = await Promise.all([
        listCollection('payments', payConstraints),
        listCollection('invoices', invConstraints),
      ]);
      setPayments([...pays].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));
      setInvoices([...invs].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));

      if (isStaff) {
        const [custs, ptrs, subs, rfds] = await Promise.all([
          listCollection('customers').catch(() => []),
          listCollection('partners').catch(() => []),
          listCollection('subscriptions').catch(() => []),
          listCollection('refunds').catch(() => []),
        ]);
        setCustomers(custs);
        setPartners(ptrs);
        setSubscriptions(subs);
        setRefunds(rfds);
      } else if (user.role === 'partner') {
        const [custs, subs] = await Promise.all([
          listCollection('customers', [where('partnerUid', '==', user.uid)]).catch(() => []),
          listCollection('subscriptions', [where('partnerUid', '==', user.uid)]).catch(() => []),
        ]);
        setCustomers(custs);
        setSubscriptions(subs);
      } else {
        const rfds = await listCollection('refunds', [where('customerId', '==', custKey)]).catch(() => []);
        setRefunds(rfds);
      }
    } catch (e: any) {
      notify(e.message || 'Could not load finance records', 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role, user?.customerId]);

  const custMap = new Map(customers.map((c) => [c.id, c]));

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const cust = custMap.get(payForm.customerId);
    if (!cust) {
      notify('Select a valid customer.', 'error');
      return;
    }

    try {
      const base = Number(payForm.amount || 0);
      const gst = payForm.gstAmount
        ? Number(payForm.gstAmount)
        : Math.round(base * 0.18 * 100) / 100;
      const id = cleanId('PAY');
      const paymentCode = `MSI-PAY-${Math.floor(10000 + Math.random() * 89999)}`;

      await createRecord('payments', id, {
        paymentCode,
        customerId: cust.id,
        customerUid: clampStr(cust.ownerUid || '', 128),
        partnerUid: clampStr(cust.partnerUid || '', 128),
        subscriptionId: clampStr(payForm.subscriptionId, 128),
        amount: base,
        gstAmount: gst,
        totalAmount: Math.round((base + gst) * 100) / 100,
        paymentMode: clampStr(payForm.paymentMode, 40),
        transactionReference: clampStr(payForm.transactionReference, 120),
        paymentDate: clampStr(payForm.paymentDate, 20),
        verificationStatus: 'pending',
        verifiedByUid: '',
        notes: clampStr(payForm.notes, 500),
        createdByUid: user.uid,
        isDemo: false,
      });

      notify(`Payment ${paymentCode} recorded for verification.`);
      setPayModal(false);
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const verifyPayment = async (p: any, status: 'verified' | 'rejected') => {
    if (!user?.uid || busyId) return;
    setBusyId(p.id);
    try {
      const cust = custMap.get(p.customerId);
      const partner = cust?.partnerId
        ? partners.find((pt) => pt.id === cust.partnerId)
        : partners.find((pt) => pt.ownerUid && pt.ownerUid === p.partnerUid);

      if (status === 'rejected') {
        await updateRecord('payments', p.id, {
          verificationStatus: 'rejected',
          verifiedByUid: user.uid,
        });
        notify('Payment marked rejected.');
        load();
        return;
      }

      const calc = await secureServerPost<{
        subtotal: number;
        cgstAmount: number;
        sgstAmount: number;
        igstAmount: number;
        totalAmount: number;
        commissionRate: number;
        commissionAmount: number;
        invoiceNumber: string;
        commissionCode: string;
      }>('/api/secure/calculate-payment-verification', {
        amount: p.amount,
        gstAmount: p.gstAmount,
        customerState: cust?.state || 'Andhra Pradesh',
        commissionType: partner?.commissionType || 'percentage',
        commissionRate: partner?.commissionRate ?? 15,
      });

      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', p.id), {
        verificationStatus: 'verified',
        verifiedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });

      if (p.subscriptionId) {
        batch.update(doc(db, 'subscriptions', p.subscriptionId), {
          paymentStatus: 'paid',
          updatedAt: serverTimestamp(),
        });
      }

      // Deterministic IDs prevent duplicate GST invoices or partner commissions on retry
      const invId = `INV_${p.id}`;
      const issuedAt = new Date().toISOString();
      batch.set(doc(db, 'invoices', invId), {
        invoiceNumber: calc.invoiceNumber,
        paymentId: p.id,
        customerId: p.customerId,
        customerUid: clampStr(p.customerUid || cust?.ownerUid || '', 128),
        customerName: clampStr(cust?.fullName || 'Client', 120),
        subtotal: calc.subtotal,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalAmount: calc.totalAmount,
        status: 'issued',
        issuedAt,
        issuedByUid: user.uid,
        isDemo: Boolean(p.isDemo),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (partner && partner.ownerUid) {
        const comId = `COM_${p.id}`;
        batch.set(doc(db, 'partner_commissions', comId), {
          commissionCode: calc.commissionCode,
          partnerId: partner.id,
          partnerUid: partner.ownerUid,
          customerId: p.customerId,
          paymentId: p.id,
          baseAmount: calc.subtotal,
          commissionRate: calc.commissionRate,
          commissionAmount: calc.commissionAmount,
          status: 'pending',
          payoutMode: '',
          payoutReference: '',
          payoutDate: '',
          approvedByUid: '',
          isDemo: Boolean(p.isDemo),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      await appendAuditLog({
        action: 'VERIFY_PAYMENT_ISSUE_INVOICE',
        entityType: 'payments',
        entityId: p.id,
        userRole: user.role,
        summary: `Verified ${p.paymentCode} & issued GST Invoice ${calc.invoiceNumber}`,
      });

      if (p.customerUid || cust?.ownerUid) {
        await createNotification({
          userUid: p.customerUid || cust?.ownerUid,
          targetRole: 'customer',
          eventType: 'Invoice Issued',
          title: `Payment Verified & Invoice ${calc.invoiceNumber} Ready`,
          message: `Your payment of ${formatINR(calc.totalAmount)} has been verified.`,
        }).catch(() => {});
      }

      notify(`Payment verified. GST Invoice ${calc.invoiceNumber} issued.`);
      load();
    } catch (err: any) {
      notify(err.message || 'Verification failed', 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (user.role !== 'admin') {
      notify('Only Super Admin can approve payment refunds.', 'error');
      return;
    }
    const pay = payments.find((p) => p.id === refundForm.paymentId);
    if (!pay) {
      notify('Select a valid verified payment.', 'error');
      return;
    }
    const refundAmount = Number(refundForm.refundAmount || 0);
    if (refundAmount <= 0 || refundAmount > Number(pay.totalAmount || 0)) {
      notify(`Refund amount must be between ₹1 and ${formatINR(pay.totalAmount)}.`, 'error');
      return;
    }
    try {
      const id = cleanId('RFD');
      const refundCode = `MSI-RFD-${Math.floor(10000 + Math.random() * 89999)}`;
      const linkedCommissions = await listCollection('partner_commissions', [
        where('paymentId', '==', pay.id),
      ]).catch(() => []);

      const batch = writeBatch(db);
      batch.set(doc(db, 'refunds', id), {
        refundCode,
        paymentId: pay.id,
        customerId: refundForm.customerId || pay.customerId,
        customerUid: clampStr(pay.customerUid || '', 128),
        refundAmount,
        reason: clampStr(refundForm.reason, 500),
        status: 'approved',
        referenceNumber: `RFD-${Date.now().toString().slice(-6)}`,
        approvedByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'payments', pay.id), {
        verificationStatus: 'refunded',
        updatedAt: serverTimestamp(),
      });
      invoices
        .filter((inv) => inv.paymentId === pay.id && inv.status !== 'refunded')
        .forEach((inv) => {
          batch.update(doc(db, 'invoices', inv.id), {
            status: 'refunded',
            updatedAt: serverTimestamp(),
          });
        });
      if (pay.subscriptionId) {
        batch.update(doc(db, 'subscriptions', pay.subscriptionId), {
          paymentStatus: 'refunded',
          updatedAt: serverTimestamp(),
        });
      }
      linkedCommissions
        .filter((cm) => cm.status !== 'reversed')
        .forEach((cm) => {
          batch.update(doc(db, 'partner_commissions', cm.id), {
            status: 'reversed',
            updatedAt: serverTimestamp(),
          });
        });

      await batch.commit();
      await appendAuditLog({
        action: 'PROCESS_REFUND_REVERSAL',
        entityType: 'refunds',
        entityId: id,
        userRole: user.role,
        summary: `Approved refund ${refundCode} (${formatINR(refundAmount)}) for ${pay.paymentCode}`,
      });
      if (pay.customerUid) {
        await createNotification({
          userUid: pay.customerUid,
          targetRole: 'customer',
          eventType: 'Refund Approved',
          title: `Refund ${refundCode} Approved`,
          message: `Refund of ${formatINR(refundAmount)} against payment ${pay.paymentCode} has been processed.`,
        }).catch(() => {});
      }
      notify(`Refund ${refundCode} approved and linked invoice/commission updated.`);
      setRefundModal(false);
      setRefundForm({
        paymentId: '',
        customerId: '',
        refundAmount: '',
        reason: '100% Cash Back Guarantee / Service Refund',
      });
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {!invoicesOnly && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Payments &amp; Accounts Verification
              </h2>
              <p className="text-xs text-slate-500">
                Record Cash, UPI, Bank Transfer, or Gateway payments. GST invoices and commissions trigger upon verification.
              </p>
            </div>
            {user?.role !== 'customer' && (
              <div className="flex gap-2">
                {user?.role === 'admin' && (
                  <Button variant="outline" onClick={() => setRefundModal(true)}>
                    Process Refund
                  </Button>
                )}
                <Button onClick={() => setPayModal(true)}>
                  <Plus className="w-4 h-4" /> Record Payment
                </Button>
              </div>
            )}
          </div>

          <Card accent="emerald">
            <CardContent className="p-0">
              <Table>
                <thead>
                  <tr>
                    <Th>Payment ID</Th>
                    {user?.role !== 'customer' && <Th>Customer</Th>}
                    <Th>Mode &amp; Ref</Th>
                    <Th>Taxable + GST</Th>
                    <Th>Total Amount</Th>
                    <Th>Date</Th>
                    <Th>Status</Th>
                    {(user?.role === 'admin' || user?.employeeRole === 'Accounts Executive') && (
                      <Th className="text-right">Verification</Th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-emerald-50/35 transition-colors">
                      <Td className="font-mono text-xs font-bold text-emerald-800">{p.paymentCode}</Td>
                      {user?.role !== 'customer' && (
                        <Td className="text-xs font-medium">
                          {custMap.get(p.customerId)?.fullName || p.customerId}
                        </Td>
                      )}
                      <Td className="text-xs">
                        <p className="font-medium text-indigo-800">{p.paymentMode}</p>
                        <p className="font-mono text-slate-500">{p.transactionReference}</p>
                      </Td>
                      <Td className="font-mono text-xs">
                        {formatINR(p.amount)} + {formatINR(p.gstAmount)}
                      </Td>
                      <Td className="font-mono tabular-nums font-bold text-slate-900">{formatINR(p.totalAmount)}</Td>
                      <Td className="font-mono text-xs">{formatDate(p.paymentDate)}</Td>
                      <Td><StatusText status={p.verificationStatus} /></Td>
                      {(user?.role === 'admin' || user?.employeeRole === 'Accounts Executive') && (
                        <Td className="text-right space-x-2 whitespace-nowrap">
                          {p.verificationStatus === 'pending' && (
                            <>
                              <Button
                                size="sm"
                                variant="emerald"
                                disabled={busyId === p.id}
                                onClick={() => verifyPayment(p, 'verified')}
                              >
                                {busyId === p.id ? 'Processing...' : 'Verify'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyId === p.id}
                                onClick={() => verifyPayment(p, 'rejected')}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                        </Td>
                      )}
                    </tr>
                  ))}
                  {payments.length === 0 && (
                    <tr>
                      <Td colSpan={8 as any} className="text-center py-8 text-xs text-slate-500">
                        No payment transactions recorded yet.
                      </Td>
                    </tr>
                  )}
                </tbody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* GST Invoices Table */}
      <Card accent="indigo">
        <CardHeader>
          <CardTitle>GST Tax Invoices</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Invoice No.</Th>
                {user?.role !== 'customer' && <Th>Customer</Th>}
                <Th>Subtotal</Th>
                <Th>CGST / SGST / IGST</Th>
                <Th>Total</Th>
                <Th>Issued</Th>
                <Th>Status</Th>
                <Th className="text-right">PDF</Th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <Td className="font-mono text-xs font-semibold text-blue-900">{inv.invoiceNumber}</Td>
                  {user?.role !== 'customer' && (
                    <Td className="text-xs font-medium">
                      {inv.customerName || custMap.get(inv.customerId)?.fullName || inv.customerId}
                    </Td>
                  )}
                  <Td className="font-mono tabular-nums text-xs">{formatINR(inv.subtotal)}</Td>
                  <Td className="font-mono tabular-nums text-xs">
                    {formatINR(inv.cgstAmount)} / {formatINR(inv.sgstAmount)} / {formatINR(inv.igstAmount)}
                  </Td>
                  <Td className="font-mono tabular-nums font-semibold">{formatINR(inv.totalAmount)}</Td>
                  <Td className="font-mono text-xs">{formatDate(inv.issuedAt)}</Td>
                  <Td><StatusText status={inv.status} /></Td>
                  <Td className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        exportInvoicePDF({
                          ...inv,
                          customerName:
                            inv.customerName ||
                            custMap.get(inv.customerId)?.fullName ||
                            user?.fullName,
                        })
                      }
                    >
                      <FileText className="w-3.5 h-3.5" /> Invoice PDF
                    </Button>
                  </Td>
                </tr>
              ))}
              {invoices.length === 0 && (
                <tr>
                  <Td colSpan={8 as any} className="text-center py-8 text-xs text-slate-500">
                    Invoices are generated automatically once payments are verified.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {!invoicesOnly && refunds.length > 0 && (
        <Card accent="rose">
          <CardHeader><CardTitle>Refund Records</CardTitle></CardHeader>
          <CardContent className="p-0">
            <Table>
              <thead>
                <tr><Th>Refund ID</Th><Th>Amount</Th><Th>Reason</Th><Th>Status</Th><Th>Reference</Th></tr>
              </thead>
              <tbody>
                {refunds.map((r) => (
                  <tr key={r.id}>
                    <Td className="font-mono text-xs">{r.refundCode}</Td>
                    <Td className="font-mono text-xs font-semibold">{formatINR(r.refundAmount)}</Td>
                    <Td className="text-xs">{r.reason}</Td>
                    <Td><StatusText status={r.status} /></Td>
                    <Td className="font-mono text-xs">{r.referenceNumber || '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Record Payment Modal */}
      <Dialog open={payModal} onClose={() => setPayModal(false)} title="Record Customer Payment">
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Customer *</Label>
              <Select required value={payForm.customerId} onChange={(e) => setPayForm({ ...payForm, customerId: e.target.value })}>
                <option value="">Select Customer...</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.fullName} ({c.customerCode})</option>)}
              </Select>
            </div>
            <div>
              <Label>Subscription (Optional)</Label>
              <Select value={payForm.subscriptionId} onChange={(e) => setPayForm({ ...payForm, subscriptionId: e.target.value })}>
                <option value="">Select Subscription...</option>
                {subscriptions
                  .filter((s) => !payForm.customerId || s.customerId === payForm.customerId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>{s.subscriptionCode} ({formatINR(s.totalAmount)})</option>
                  ))}
              </Select>
            </div>
            <div><Label>Base Amount (Excl. GST) *</Label><Input required type="number" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></div>
            <div><Label>GST Amount (18% auto if blank)</Label><Input type="number" value={payForm.gstAmount} onChange={(e) => setPayForm({ ...payForm, gstAmount: e.target.value })} /></div>
            <div>
              <Label>Payment Mode *</Label>
              <Select value={payForm.paymentMode} onChange={(e) => setPayForm({ ...payForm, paymentMode: e.target.value })}>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                <option value="Cash">Cash</option>
                <option value="Payment Gateway">Payment Gateway</option>
              </Select>
            </div>
            <div><Label>Transaction Reference *</Label><Input required placeholder="UTR / UPI Ref / Receipt No." value={payForm.transactionReference} onChange={(e) => setPayForm({ ...payForm, transactionReference: e.target.value })} /></div>
            <div><Label>Payment Date *</Label><Input required type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} /></div>
          </div>
          <div><Label>Notes</Label><Input value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayModal(false)}>Cancel</Button>
            <Button type="submit">Save Payment Entry</Button>
          </div>
        </form>
      </Dialog>

      {/* Refund Modal */}
      <Dialog open={refundModal} onClose={() => setRefundModal(false)} title="Approve Payment Refund">
        <form onSubmit={handleRefund} className="space-y-3">
          <div>
            <Label>Verified Payment *</Label>
            <Select
              required
              value={refundForm.paymentId}
              onChange={(e) => {
                const selectedPay = payments.find((p) => p.id === e.target.value);
                setRefundForm({
                  ...refundForm,
                  paymentId: e.target.value,
                  customerId: selectedPay?.customerId || '',
                  refundAmount: selectedPay ? String(selectedPay.totalAmount) : '',
                });
              }}
            >
              <option value="">Select Payment...</option>
              {payments.filter((p) => p.verificationStatus === 'verified').map((p) => (
                <option key={p.id} value={p.id}>
                  {p.paymentCode} — {custMap.get(p.customerId)?.fullName || p.customerId} ({formatINR(p.totalAmount)})
                </option>
              ))}
            </Select>
          </div>
          <div><Label>Refund Amount (INR) *</Label><Input required type="number" min={1} value={refundForm.refundAmount} onChange={(e) => setRefundForm({ ...refundForm, refundAmount: e.target.value })} /></div>
          <div><Label>Reason *</Label><Input required value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRefundModal(false)}>Cancel</Button>
            <Button type="submit">Approve Refund</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// ==================== PARTNER COMMISSIONS VIEW ====================

export function CommissionsView() {
  const { user, notify } = useAuth();
  const [commissions, setCommissions] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [payoutModal, setPayoutModal] = useState<any>(null);
  const [payoutRef, setPayoutRef] = useState('');
  const [payoutMode, setPayoutMode] = useState('Bank Transfer');

  const load = async () => {
    if (!user?.uid) return;
    const isStaff = user.role === 'admin' || user.role === 'employee';
    const constraints = isStaff ? [] : [where('partnerUid', '==', user.uid)];
    const ptrConstraints = isStaff ? [] : [where('ownerUid', '==', user.uid)];
    try {
      const [rows, ptrs] = await Promise.all([
        listCollection('partner_commissions', constraints),
        listCollection('partners', ptrConstraints).catch(() => []),
      ]);
      setCommissions(
        [...rows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)))
      );
      setPartners(ptrs);
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role]);

  const partnerMap = new Map(partners.map((pt) => [pt.id, pt]));

  const formatRateLabel = (c: any) => {
    const pt = partnerMap.get(c.partnerId);
    const isFixed =
      pt?.commissionType === 'fixed' || Number(c.commissionAmount) === Number(c.commissionRate);
    return isFixed ? `${formatINR(c.commissionRate)} (Fixed)` : `${c.commissionRate}%`;
  };

  const approveCommission = async (id: string) => {
    if (!user?.uid) return;
    try {
      await updateRecord('partner_commissions', id, {
        status: 'approved',
        approvedByUid: user.uid,
      });
      notify('Commission approved for payout.');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const handlePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutModal) return;
    try {
      await updateRecord('partner_commissions', payoutModal.id, {
        status: 'paid',
        payoutMode: clampStr(payoutMode, 40),
        payoutReference: clampStr(payoutRef, 80),
        payoutDate: new Date().toISOString().slice(0, 10),
      });
      if (payoutModal.partnerUid) {
        await createNotification({
          userUid: payoutModal.partnerUid,
          targetRole: 'partner',
          eventType: 'Commission Payout',
          title: `Commission ${payoutModal.commissionCode} Paid`,
          message: `Payout of ${formatINR(payoutModal.commissionAmount)} processed via ${payoutMode} (Ref: ${payoutRef}).`,
        }).catch(() => {});
      }
      notify('Commission payout recorded.');
      setPayoutModal(null);
      setPayoutRef('');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const totalEarned = commissions
    .filter((c) => c.status !== 'reversed')
    .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
  const payableAmount = commissions
    .filter((c) => c.status === 'pending' || c.status === 'approved')
    .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
  const paidOutAmount = commissions
    .filter((c) => c.status === 'paid')
    .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);
  const reversedAmount = commissions
    .filter((c) => c.status === 'reversed')
    .reduce((s, c) => s + Number(c.commissionAmount || 0), 0);

  const exportStatement = (format: 'csv' | 'pdf') => {
    const rows = commissions.map((c) => ({
      CommissionCode: c.commissionCode,
      Partner: partnerMap.get(c.partnerId)?.firmName || c.partnerId,
      BaseAmountINR: c.baseAmount,
      RateOrFlat: formatRateLabel(c),
      CommissionINR: c.commissionAmount,
      Status: c.status,
      PayoutRef: c.payoutReference || 'Pending',
    }));
    if (format === 'csv') exportRowsToCSV('Partner Commission Statement', rows, 'commission_statement');
    else exportRowsToPDF('Partner Commission Statement', rows, 'commission_statement');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Partner Commission Ledger
          </h2>
          <p className="text-xs text-slate-500">
            Calculated strictly after payment verification; download statements or record bank payouts
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => exportStatement('csv')}>
            <Download className="w-3.5 h-3.5" /> CSV Statement
          </Button>
          <Button variant="outline" size="sm" onClick={() => exportStatement('pdf')}>
            <Download className="w-3.5 h-3.5" /> PDF Statement
          </Button>
        </div>
      </div>

      {/* Commission Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Earned', value: formatINR(totalEarned), bar: 'bg-blue-600', text: 'text-blue-900' },
          { label: 'Pending / Approved Payable', value: formatINR(payableAmount), bar: 'bg-amber-500', text: 'text-amber-800' },
          { label: 'Paid Out', value: formatINR(paidOutAmount), bar: 'bg-emerald-600', text: 'text-emerald-800' },
          { label: 'Reversed (Refunds)', value: formatINR(reversedAmount), bar: 'bg-rose-500', text: 'text-rose-800' },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-2xs">
            <div className={`h-1 w-full ${kpi.bar}`} />
            <div className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">{kpi.label}</p>
              <p className={`font-mono tabular-nums text-lg font-bold mt-1 ${kpi.text}`}>{kpi.value}</p>
            </div>
          </div>
        ))}
      </div>

      <Card accent="amber">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Commission ID</Th>
                {user?.role !== 'partner' && <Th>Partner</Th>}
                <Th>Base Taxable</Th>
                <Th>Rate / Structure</Th>
                <Th>Commission Earned</Th>
                <Th>Status</Th>
                <Th>Payout Ref</Th>
                {user?.role === 'admin' && <Th className="text-right">Actions</Th>}
              </tr>
            </thead>
            <tbody>
              {commissions.map((c) => (
                <tr key={c.id} className="hover:bg-amber-50/35 transition-colors">
                  <Td className="font-mono text-xs font-bold text-amber-800">{c.commissionCode}</Td>
                  {user?.role !== 'partner' && (
                    <Td className="text-xs font-medium">
                      {partnerMap.get(c.partnerId)?.firmName || c.partnerId}
                    </Td>
                  )}
                  <Td className="font-mono tabular-nums text-xs">{formatINR(c.baseAmount)}</Td>
                  <Td className="font-mono text-xs text-indigo-700 font-semibold">{formatRateLabel(c)}</Td>
                  <Td className="font-mono tabular-nums font-bold text-emerald-700">
                    {formatINR(c.commissionAmount)}
                  </Td>
                  <Td><StatusText status={c.status} /></Td>
                  <Td className="font-mono text-xs">
                    {c.payoutReference ? `${c.payoutReference} (${c.payoutDate})` : '—'}
                  </Td>
                  {user?.role === 'admin' && (
                    <Td className="text-right space-x-2 whitespace-nowrap">
                      {c.status === 'pending' && (
                        <Button size="sm" variant="emerald" onClick={() => approveCommission(c.id)}>
                          Approve
                        </Button>
                      )}
                      {c.status === 'approved' && (
                        <Button size="sm" variant="amber" onClick={() => setPayoutModal(c)}>
                          Record Payout
                        </Button>
                      )}
                    </Td>
                  )}
                </tr>
              ))}
              {commissions.length === 0 && (
                <tr>
                  <Td colSpan={8 as any} className="text-center py-8 text-xs text-slate-500">
                    No commissions earned yet. Commissions appear after verified customer payments.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(payoutModal)} onClose={() => setPayoutModal(null)} title="Record Commission Payout">
        {payoutModal && (
          <form onSubmit={handlePayout} className="space-y-3">
            <p className="text-xs text-slate-600">
              Recording payout for <strong>{payoutModal.commissionCode}</strong> — Amount:{' '}
              <strong>{formatINR(payoutModal.commissionAmount)}</strong>
            </p>
            <div>
              <Label>Payment Mode</Label>
              <Select value={payoutMode} onChange={(e) => setPayoutMode(e.target.value)}>
                <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                <option value="UPI">UPI</option>
              </Select>
            </div>
            <div>
              <Label>Bank / UTR Reference Number *</Label>
              <Input required value={payoutRef} onChange={(e) => setPayoutRef(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPayoutModal(null)}>Cancel</Button>
              <Button type="submit">Confirm Payout</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
