import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, Plus, MailCheck } from 'lucide-react';
import { createUserWithEmailAndPassword, sendEmailVerification, signOut } from 'firebase/auth';
import { doc, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import { db, getSecondaryProvisionerAuth } from '../../lib/firebase.ts';
import {
  appendAuditLog,
  clampStr,
  cleanId,
  createNotification,
  createRecord,
  emailToInviteId,
  listCollection,
  secureServerPost,
  tsToIso,
  updateRecord,
} from '../../lib/crmStore.ts';
import { formatDate } from '../../lib/utils.ts';
import {
  Button,
  Card,
  CardContent,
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

// ==================== PARTNERS VIEW ====================

export function PartnersView() {
  const { user, notify } = useAuth();
  const [partners, setPartners] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [filterTab, setFilterTab] = useState<'all' | 'active' | 'pending_approval' | 'suspended'>(
    'all'
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [editPartner, setEditPartner] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    commissionType: 'percentage',
    commissionRate: '15',
    kycStatus: 'verified',
    partnerStatus: 'active',
    state: '',
    district: '',
    mobile: '',
    businessAddress: '',
  });
  const [form, setForm] = useState({
    fullName: '',
    firmName: '',
    mobile: '',
    email: '',
    panNumber: '',
    businessAddress: '',
    state: 'Andhra Pradesh',
    district: '',
    bankAccountNumber: '',
    ifscCode: '',
    commissionType: 'percentage',
    commissionRate: '15',
  });

  const load = async () => {
    try {
      const [pRows, cRows] = await Promise.all([
        listCollection('partners'),
        listCollection('customers').catch(() => []),
      ]);
      setPartners(
        [...pRows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)))
      );
      setCustomers(cRows);
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const updatePartner = async (p: any, updates: Record<string, any>) => {
    try {
      await updateRecord('partners', p.id, updates);
      await appendAuditLog({
        action: 'UPDATE_PARTNER',
        entityType: 'partners',
        entityId: p.id,
        userRole: user?.role || 'admin',
        summary: `Updated partner ${p.partnerCode}: ${JSON.stringify(updates)}`,
      });
      if (p.ownerUid && updates.partnerStatus) {
        await createNotification({
          userUid: p.ownerUid,
          targetRole: 'partner',
          eventType: 'Partner Status',
          title: `Partner Account ${updates.partnerStatus.toUpperCase()}`,
          message: `Your partner profile (${p.partnerCode}) status is now ${updates.partnerStatus}.`,
        }).catch(() => {});
      }
      notify('Partner record updated.');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const openEdit = (p: any) => {
    setEditPartner(p);
    setEditForm({
      commissionType: p.commissionType || 'percentage',
      commissionRate: String(p.commissionRate ?? 15),
      kycStatus: p.kycStatus || 'pending',
      partnerStatus: p.partnerStatus || 'pending_approval',
      state: p.state || '',
      district: p.district || '',
      mobile: p.mobile || '',
      businessAddress: p.businessAddress || '',
    });
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPartner) return;
    await updatePartner(editPartner, {
      commissionType: editForm.commissionType === 'fixed' ? 'fixed' : 'percentage',
      commissionRate: Math.max(0, Number(editForm.commissionRate || 0)),
      kycStatus: editForm.kycStatus,
      partnerStatus: editForm.partnerStatus,
      state: clampStr(editForm.state, 80),
      district: clampStr(editForm.district, 80),
      mobile: clampStr(editForm.mobile, 20),
      businessAddress: clampStr(editForm.businessAddress, 300),
    });
    setEditPartner(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const kyc = await secureServerPost<{
        panMasked: string;
        bankAccountMasked: string;
        ifscCode: string;
        mobile: string;
      }>('/api/secure/validate-kyc', {
        panNumber: form.panNumber,
        bankAccountNumber: form.bankAccountNumber,
        ifscCode: form.ifscCode,
        mobile: form.mobile,
      });

      const id = cleanId('PTR');
      const partnerCode = `MSI-PTR-${Math.floor(1000 + Math.random() * 8999)}`;
      await createRecord('partners', id, {
        partnerCode,
        ownerUid: '',
        fullName: clampStr(form.fullName, 120),
        firmName: clampStr(form.firmName, 160),
        mobile: clampStr(kyc.mobile || form.mobile, 20),
        whatsappNumber: clampStr(kyc.mobile || form.mobile, 20),
        email: clampStr(form.email.trim().toLowerCase(), 160),
        panMasked: clampStr(kyc.panMasked, 20),
        businessAddress: clampStr(form.businessAddress, 300),
        state: clampStr(form.state, 80),
        district: clampStr(form.district, 80),
        bankAccountMasked: clampStr(kyc.bankAccountMasked, 32),
        ifscCode: clampStr(kyc.ifscCode, 16),
        kycStatus: 'verified',
        partnerStatus: 'active',
        commissionType: form.commissionType === 'fixed' ? 'fixed' : 'percentage',
        commissionRate: Number(form.commissionRate || 15),
      });
      notify(`Partner ${partnerCode} created and activated.`);
      setCreateOpen(false);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const filtered = partners.filter((p) => filterTab === 'all' || p.partnerStatus === filterTab);
  const percentPartners = partners.filter((p) => p.commissionType !== 'fixed');
  const avgRate = percentPartners.length
    ? (
        percentPartners.reduce((s, p) => s + Number(p.commissionRate || 0), 0) /
        percentPartners.length
      ).toFixed(1)
    : '0';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Channel Partner Network</h2>
          <p className="text-xs text-slate-500">
            Verify KYC, approve partner registrations, and manage commission terms
          </p>
        </div>
        {user?.role === 'admin' && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Add Partner
          </Button>
        )}
      </div>

      {/* Partner KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-blue-600" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Total Partners</p>
            <p className="font-mono tabular-nums text-xl font-bold text-blue-950 mt-1">
              {partners.length}
            </p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-emerald-600" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Active Partners</p>
            <p className="font-mono tabular-nums text-xl font-bold text-emerald-700 mt-1">
              {partners.filter((p) => p.partnerStatus === 'active').length}
            </p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-amber-500" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Pending KYC Approval</p>
            <p className="font-mono tabular-nums text-xl font-bold text-amber-700 mt-1">
              {partners.filter((p) => p.partnerStatus === 'pending_approval').length}
            </p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="h-1 w-full bg-indigo-600" />
          <div className="p-4">
            <p className="text-xs font-semibold text-slate-500">Avg. % Commission</p>
            <p className="font-mono tabular-nums text-xl font-bold text-indigo-800 mt-1">{avgRate}%</p>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {(
          [
            { id: 'all', label: 'All Partners' },
            { id: 'active', label: 'Active' },
            { id: 'pending_approval', label: 'Pending Approval' },
            { id: 'suspended', label: 'Suspended' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilterTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              filterTab === t.id
                ? 'bg-gradient-to-r from-teal-700 to-emerald-600 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-teal-50/60'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card accent="teal">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Partner ID</Th>
                <Th>Firm &amp; Owner</Th>
                <Th>Location</Th>
                <Th>Clients</Th>
                <Th>PAN / IFSC</Th>
                <Th>KYC Status</Th>
                <Th>Partner Status</Th>
                <Th>Commission</Th>
                {user?.role === 'admin' && <Th className="text-right">Approval Actions</Th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const clientCount = customers.filter(
                  (c) => c.partnerId === p.id || (p.ownerUid && c.partnerUid === p.ownerUid)
                ).length;
                return (
                  <tr key={p.id} className="hover:bg-teal-50/30 transition-colors">
                    <Td className="font-mono text-xs font-bold text-teal-800">{p.partnerCode}</Td>
                    <Td>
                      <p className="font-medium text-slate-900">{p.firmName}</p>
                      <p className="text-xs text-slate-500">
                        {p.fullName} · {p.mobile}
                      </p>
                    </Td>
                    <Td className="text-xs">
                      {p.district}, {p.state}
                    </Td>
                    <Td className="font-mono tabular-nums text-xs font-semibold text-blue-900">
                      {clientCount}
                    </Td>
                    <Td className="font-mono text-xs">
                      {p.panMasked || '—'} · {p.ifscCode || '—'}
                    </Td>
                    <Td>
                      <StatusText status={p.kycStatus} />
                    </Td>
                    <Td>
                      <StatusText status={p.partnerStatus} />
                    </Td>
                    <Td className="font-mono text-xs font-semibold text-amber-700">
                      {p.commissionType === 'fixed' ? `₹${p.commissionRate}` : `${p.commissionRate}%`}
                    </Td>
                    {user?.role === 'admin' && (
                      <Td className="text-right space-x-1.5 whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>
                          <Edit3 className="w-3.5 h-3.5" /> Terms
                        </Button>
                        {p.partnerStatus !== 'active' && (
                          <Button
                            size="sm"
                            variant="emerald"
                            onClick={() =>
                              updatePartner(p, { kycStatus: 'verified', partnerStatus: 'active' })
                            }
                          >
                            Approve &amp; Activate
                          </Button>
                        )}
                        {p.partnerStatus === 'active' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => updatePartner(p, { partnerStatus: 'suspended' })}
                          >
                            Suspend
                          </Button>
                        )}
                      </Td>
                    )}
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <Td colSpan={9 as any} className="text-center py-8 text-xs text-slate-500">
                    No partner records found.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Onboard Channel Partner">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Full Name *</Label>
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div>
              <Label>Firm Name *</Label>
              <Input required value={form.firmName} onChange={(e) => setForm({ ...form, firmName: e.target.value })} />
            </div>
            <div>
              <Label>Mobile *</Label>
              <Input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </div>
            <div>
              <Label>Email *</Label>
              <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label>PAN *</Label>
              <Input
                required
                placeholder="ABCDE1234F"
                value={form.panNumber}
                onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <Label>State *</Label>
              <Input required value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </div>
            <div>
              <Label>District *</Label>
              <Input required value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
            </div>
            <div>
              <Label>IFSC Code</Label>
              <Input
                placeholder="SBIN0001234"
                value={form.ifscCode}
                onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <Label>Commission Type</Label>
              <Select value={form.commissionType} onChange={(e) => setForm({ ...form, commissionType: e.target.value })}>
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Amount (INR)</option>
              </Select>
            </div>
            <div>
              <Label>Commission Rate</Label>
              <Input type="number" value={form.commissionRate} onChange={(e) => setForm({ ...form, commissionRate: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>Business Address</Label>
            <Input value={form.businessAddress} onChange={(e) => setForm({ ...form, businessAddress: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create Partner</Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Partner Terms Modal */}
      <Dialog
        open={Boolean(editPartner)}
        onClose={() => setEditPartner(null)}
        title={editPartner ? `Edit Partner Terms · ${editPartner.partnerCode}` : 'Edit Partner'}
      >
        <form onSubmit={handleEditSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Commission Type</Label>
              <Select
                value={editForm.commissionType}
                onChange={(e) => setEditForm({ ...editForm, commissionType: e.target.value })}
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Amount (INR)</option>
              </Select>
            </div>
            <div>
              <Label>Commission Rate</Label>
              <Input
                type="number"
                min={0}
                value={editForm.commissionRate}
                onChange={(e) => setEditForm({ ...editForm, commissionRate: e.target.value })}
              />
            </div>
            <div>
              <Label>KYC Status</Label>
              <Select
                value={editForm.kycStatus}
                onChange={(e) => setEditForm({ ...editForm, kycStatus: e.target.value })}
              >
                <option value="pending">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
              </Select>
            </div>
            <div>
              <Label>Partner Account Status</Label>
              <Select
                value={editForm.partnerStatus}
                onChange={(e) => setEditForm({ ...editForm, partnerStatus: e.target.value })}
              >
                <option value="pending_approval">Pending Approval</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </Select>
            </div>
            <div>
              <Label>District</Label>
              <Input
                value={editForm.district}
                onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
              />
            </div>
            <div>
              <Label>State</Label>
              <Input
                value={editForm.state}
                onChange={(e) => setEditForm({ ...editForm, state: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Mobile</Label>
            <Input
              value={editForm.mobile}
              onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
            />
          </div>
          <div>
            <Label>Business Address</Label>
            <Input
              value={editForm.businessAddress}
              onChange={(e) => setEditForm({ ...editForm, businessAddress: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditPartner(null)}>Cancel</Button>
            <Button type="submit">Save Partner Terms</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// ==================== EMPLOYEES VIEW ====================

const EMPLOYEE_ROLES = [
  'Sales Executive',
  'Credit Analyst',
  'Documentation Executive',
  'Dispute Executive',
  'Customer Support',
  'Accounts Executive',
  'Team Manager',
];

export function EmployeesView() {
  const { user, notify } = useAuth();
  const [employees, setEmployees] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    mobile: '',
    email: '',
    designation: 'Credit Analyst',
    department: 'Credit Operations',
    initialPassword: '',
  });

  const load = async () => {
    try {
      const [empRows, custRows, taskRows] = await Promise.all([
        listCollection('employees'),
        listCollection('customers').catch(() => []),
        listCollection('tasks').catch(() => []),
      ]);
      setEmployees(empRows);
      setCustomers(custRows);
      setTasks(taskRows);
      if (user?.role === 'admin') {
        const invRows = await listCollection('employee_invites').catch(() => []);
        setInvites(invRows.filter((i) => i.status !== 'claimed'));
      }
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.role]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    try {
      const cleanEmail = form.email.trim().toLowerCase();
      const inviteId = emailToInviteId(cleanEmail);
      const employeeCode = `MSI-EMP-${Math.floor(1000 + Math.random() * 8999)}`;

      await createRecord('employee_invites', inviteId, {
        employeeCode,
        fullName: clampStr(form.fullName, 120),
        email: clampStr(cleanEmail, 160),
        mobile: clampStr(form.mobile, 20),
        designation: form.designation,
        department: clampStr(form.department, 80),
        status: 'active',
        createdByUid: user.uid,
      });

      if (form.initialPassword && form.initialPassword.length >= 8) {
        try {
          const secAuth = getSecondaryProvisionerAuth();
          const cred = await createUserWithEmailAndPassword(
            secAuth,
            cleanEmail,
            form.initialPassword
          );
          await sendEmailVerification(cred.user).catch(() => {});
          await signOut(secAuth);
        } catch {
          // Google Sign-In claim works automatically
        }
      }

      await appendAuditLog({
        action: 'INVITE_EMPLOYEE',
        entityType: 'employee_invites',
        entityId: inviteId,
        userRole: user.role,
        summary: `Invited staff member ${form.fullName} (${cleanEmail}) as ${form.designation}`,
      });

      notify(
        `Staff invite ${employeeCode} created for ${cleanEmail}. Ask them to sign in with Google on the Admin Portal.`
      );
      setCreateOpen(false);
      setForm({
        fullName: '',
        mobile: '',
        email: '',
        designation: 'Credit Analyst',
        department: 'Credit Operations',
        initialPassword: '',
      });
      load();
    } catch (e: any) {
      notify(e.message || 'Could not create employee invite.', 'error');
    }
  };

  const toggleStatus = async (emp: any) => {
    const next = emp.status === 'active' ? 'suspended' : 'active';
    await updateRecord('employees', emp.id, { status: next });
    notify(`Employee ${next}.`);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Employee Directory &amp; Staff Invitations
          </h2>
          <p className="text-xs text-slate-500">
            Admin-invited staff sign in via Google on the Admin &amp; Operations Portal to activate
          </p>
        </div>
        {user?.role === 'admin' && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Create Staff Account
          </Button>
        )}
      </div>

      {invites.length > 0 && (
        <Card accent="indigo" className="border-indigo-200 bg-indigo-50/40">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-950">
              <MailCheck className="w-4 h-4 text-indigo-700" />
              <span>Pending Staff Invitations ({invites.length})</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {invites.map((inv) => (
                <div
                  key={inv.id}
                  className="bg-white border border-indigo-200 rounded-lg px-3 py-2 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {inv.fullName} ({inv.employeeCode})
                    </p>
                    <p className="text-slate-500">
                      {inv.email} · {inv.designation}
                    </p>
                  </div>
                  <StatusText status={inv.status} />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card accent="blue">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Employee</Th>
                <Th>Designation</Th>
                <Th>Assigned Customers</Th>
                <Th>Tasks (Done / Pending)</Th>
                <Th>Status</Th>
                {user?.role === 'admin' && <Th className="text-right">Actions</Th>}
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => {
                const custCount = customers.filter((c) => c.assignedEmployeeUid === e.uid).length;
                const empTasks = tasks.filter((t) => t.assignedEmployeeUid === e.uid);
                const done = empTasks.filter((t) => t.status === 'completed').length;
                const pend = empTasks.filter((t) => t.status !== 'completed').length;
                return (
                  <tr key={e.id}>
                    <Td className="font-mono text-xs font-semibold text-blue-900">
                      {e.employeeCode}
                    </Td>
                    <Td>
                      <p className="font-medium text-slate-900">{e.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {e.email} · {e.mobile}
                      </p>
                    </Td>
                    <Td className="text-xs">{e.designation}</Td>
                    <Td className="font-mono tabular-nums text-xs">{custCount}</Td>
                    <Td className="font-mono tabular-nums text-xs">
                      {done} / {pend}
                    </Td>
                    <Td>
                      <StatusText status={e.status} />
                    </Td>
                    {user?.role === 'admin' && (
                      <Td className="text-right">
                        <Button size="sm" variant="outline" onClick={() => toggleStatus(e)}>
                          {e.status === 'active' ? 'Suspend' : 'Activate'}
                        </Button>
                      </Td>
                    )}
                  </tr>
                );
              })}
              {employees.length === 0 && (
                <tr>
                  <Td colSpan={7 as any} className="text-center py-8 text-xs text-slate-500">
                    No active employees claimed yet. Create a staff invite above.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Invite / Create Employee Account"
        subtitle="Staff member signs in with Google using this corporate email to activate their role."
      >
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Full Name *</Label>
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div>
              <Label>Mobile *</Label>
              <Input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </div>
            <div>
              <Label>Google / Corporate Email *</Label>
              <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label>Designation Role *</Label>
              <Select value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })}>
                {EMPLOYEE_ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Department</Label>
              <Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
            </div>
            <div>
              <Label>Optional Initial Password (min 8 chars)</Label>
              <Input type="password" value={form.initialPassword} onChange={(e) => setForm({ ...form, initialPassword: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Issue Staff Invite</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// ==================== LEADS VIEW ====================

const LEAD_SOURCES = [
  'Website',
  'Website (myscoreindia.co.in)',
  'Direct Enquiry',
  'WhatsApp',
  'Phone Call',
  'Partner',
  'Facebook',
  'Instagram',
  'Google',
  'Referral',
  'Other',
];

const LEAD_STATUSES = [
  'New Lead',
  'Contacted',
  'Interested',
  'Follow-up Required',
  'Documents Pending',
  'Package Shared',
  'Payment Pending',
  'Converted',
  'Not Interested',
  'Lost',
];

export function LeadsView({ initialSearch = '' }: { initialSearch?: string }) {
  const { user, notify } = useAuth();
  const [leads, setLeads] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editLead, setEditLead] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    nextFollowupDate: '',
    conversationNotes: '',
    assignedEmployeeUid: '',
    city: '',
    state: '',
  });
  const [form, setForm] = useState({
    fullName: '',
    mobile: '',
    whatsappNumber: '',
    email: '',
    city: '',
    state: 'Andhra Pradesh',
    source: 'Website',
    nextFollowupDate: new Date().toISOString().slice(0, 10),
    conversationNotes: '',
  });

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const leadConstraints = isStaff ? [] : [where('partnerUid', '==', user.uid)];
      const custConstraints = isStaff ? [] : [where('partnerUid', '==', user.uid)];
      const [rows, custRows] = await Promise.all([
        listCollection('leads', leadConstraints),
        listCollection('customers', custConstraints).catch(() => []),
      ]);
      setLeads([...rows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));
      setCustomers(custRows);
      if (isStaff) {
        const empRows = await listCollection('employees').catch(() => []);
        setEmployees(empRows);
      }
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (user.role === 'partner' && user.partnerStatus !== 'active') {
      notify('Partner account approval is required before creating leads.', 'error');
      return;
    }

    try {
      const cleanMobile = form.mobile.replace(/\s+/g, '');
      const dupLead = leads.find((l) => l.mobile === cleanMobile);
      if (dupLead) {
        notify(`Duplicate mobile lead already exists (${dupLead.leadCode}).`, 'error');
        return;
      }
      const dupCust = customers.find((c) => c.mobile === cleanMobile);
      if (dupCust) {
        notify(`This mobile already belongs to existing customer ${dupCust.customerCode}.`, 'error');
        return;
      }
      const id = cleanId('LD');
      const leadCode = `MSI-LD-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('leads', id, {
        leadCode,
        partnerUid: user.role === 'partner' ? user.uid : '',
        assignedEmployeeUid: user.role === 'employee' ? user.uid : '',
        createdByUid: user.uid,
        fullName: clampStr(form.fullName, 120),
        mobile: clampStr(cleanMobile, 20),
        whatsappNumber: clampStr(form.whatsappNumber || cleanMobile, 20),
        email: clampStr(form.email.trim().toLowerCase(), 160),
        city: clampStr(form.city, 80),
        state: clampStr(form.state, 80),
        source: clampStr(user.role === 'partner' ? 'Partner' : form.source, 64),
        nextFollowupDate: clampStr(form.nextFollowupDate, 20),
        status: 'New Lead',
        conversationNotes: clampStr(form.conversationNotes, 2000),
        convertedCustomerId: '',
        isDemo: false,
      });
      notify(`Lead ${leadCode} saved.`);
      setCreateOpen(false);
      setForm({
        fullName: '',
        mobile: '',
        whatsappNumber: '',
        email: '',
        city: '',
        state: 'Andhra Pradesh',
        source: 'Website',
        nextFollowupDate: new Date().toISOString().slice(0, 10),
        conversationNotes: '',
      });
      load();
    } catch (e: any) {
      notify(e.message || 'Could not save lead.', 'error');
    }
  };

  const updateLeadStatus = async (lead: any, status: string) => {
    try {
      await updateRecord('leads', lead.id, { status });
      notify('Lead status updated.');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const openEditLead = (l: any) => {
    setEditLead(l);
    setEditForm({
      nextFollowupDate: l.nextFollowupDate || new Date().toISOString().slice(0, 10),
      conversationNotes: l.conversationNotes || '',
      assignedEmployeeUid: l.assignedEmployeeUid || '',
      city: l.city || '',
      state: l.state || '',
    });
  };

  const handleSaveEditLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLead) return;
    try {
      const isStaff = user?.role === 'admin' || user?.role === 'employee';
      const updates: Record<string, any> = {
        nextFollowupDate: clampStr(editForm.nextFollowupDate, 20),
        conversationNotes: clampStr(editForm.conversationNotes, 2000),
      };
      if (isStaff) {
        updates.assignedEmployeeUid = clampStr(editForm.assignedEmployeeUid, 128);
        updates.city = clampStr(editForm.city, 80);
        updates.state = clampStr(editForm.state, 80);
      }
      await updateRecord('leads', editLead.id, updates);
      notify('Lead notes & follow-up updated.');
      setEditLead(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Could not update lead.', 'error');
    }
  };

  const convertLead = async (lead: any) => {
    if (!user?.uid) return;
    try {
      const custId = cleanId('CUST');
      const customerCode = `MSI-CUST-${Math.floor(10000 + Math.random() * 89999)}`;
      const batch = writeBatch(db);
      batch.set(doc(db, 'customers', custId), {
        customerCode,
        ownerUid: '',
        partnerId: clampStr(lead.partnerUid || '', 128),
        partnerUid: clampStr(lead.partnerUid || '', 128),
        assignedEmployeeUid: clampStr(lead.assignedEmployeeUid || user.uid, 128),
        fullName: clampStr(lead.fullName, 120),
        mobile: clampStr(lead.mobile, 20),
        whatsappNumber: clampStr(lead.whatsappNumber || lead.mobile, 20),
        email: clampStr(lead.email || `${custId.toLowerCase()}@client.myscore.ind.in`, 160),
        dob: '',
        panMasked: '',
        address: '',
        state: clampStr(lead.state || '', 80),
        district: '',
        city: clampStr(lead.city || '', 80),
        pinCode: '',
        occupation: '',
        employmentType: 'Salaried',
        customerSource: clampStr(lead.source || 'Lead Conversion', 64),
        registrationDate: new Date().toISOString().slice(0, 10),
        status: 'active',
        notes: clampStr(lead.conversationNotes || `Converted from ${lead.leadCode}`, 2000),
        consentAccepted: true,
        isDemo: Boolean(lead.isDemo),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'leads', lead.id), {
        status: 'Converted',
        convertedCustomerId: custId,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await appendAuditLog({
        action: 'CONVERT_LEAD',
        entityType: 'leads',
        entityId: lead.id,
        userRole: user.role,
        summary: `Converted ${lead.leadCode} into Customer ${customerCode}`,
      });

      notify(`Converted ${lead.leadCode} to Customer ${customerCode}!`);
      load();
    } catch (e: any) {
      notify(e.message || 'Lead conversion failed', 'error');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (sourceFilter !== 'all' && l.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        (l.leadCode || '').toLowerCase().includes(q) ||
        (l.fullName || '').toLowerCase().includes(q) ||
        (l.mobile || '').toLowerCase().includes(q) ||
        (l.city || '').toLowerCase().includes(q)
      );
    });
  }, [leads, search, statusFilter, sourceFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Leads &amp; Enquiry Pipeline
          </h2>
          <p className="text-xs text-slate-500">
            Track enquiries, schedule follow-ups, prevent duplicate leads, and convert to customers
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Input
            className="w-48"
            placeholder="Filter leads..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            className="w-40"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </Select>
          <Select
            className="w-40"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
          >
            <option value="all">All Sources</option>
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </Select>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> New Lead
          </Button>
        </div>
      </div>

      <Card accent="amber">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Lead ID</Th>
                <Th>Prospect</Th>
                <Th>Source</Th>
                <Th>Follow-up Date</Th>
                <Th>Status</Th>
                <Th>Notes</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-amber-50/35 transition-colors">
                  <Td className="font-mono text-xs font-bold text-amber-800">{l.leadCode}</Td>
                  <Td>
                    <p className="font-medium text-slate-900">{l.fullName}</p>
                    <p className="font-mono text-xs text-slate-500">
                      {l.mobile} · {l.city || '—'}
                    </p>
                  </Td>
                  <Td className="text-xs font-medium text-indigo-700">{l.source}</Td>
                  <Td className="font-mono text-xs">{formatDate(l.nextFollowupDate)}</Td>
                  <Td>
                    <Select
                      className="h-8 text-xs w-44"
                      value={l.status}
                      disabled={Boolean(l.convertedCustomerId)}
                      onChange={(e) => updateLeadStatus(l, e.target.value)}
                    >
                      {LEAD_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </Select>
                  </Td>
                  <Td className="text-xs max-w-xs truncate">{l.conversationNotes || '—'}</Td>
                  <Td className="text-right space-x-1.5 whitespace-nowrap">
                    {!l.convertedCustomerId && (
                      <Button size="sm" variant="ghost" onClick={() => openEditLead(l)}>
                        <Edit3 className="w-3.5 h-3.5" /> Notes
                      </Button>
                    )}
                    {!l.convertedCustomerId ? (
                      (user?.role === 'admin' || user?.role === 'employee') ? (
                        <Button size="sm" variant="emerald" onClick={() => convertLead(l)}>
                          Convert to Customer
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-500">Staff Converts</span>
                      )
                    ) : (
                      <StatusText status="Converted" />
                    )}
                  </Td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <Td colSpan={7 as any} className="text-center py-8 text-xs text-slate-500">
                    No leads match your filters.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Add New Lead / Enquiry">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Full Name *</Label>
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div>
              <Label>Mobile Number *</Label>
              <Input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </div>
            <div>
              <Label>WhatsApp Number</Label>
              <Input value={form.whatsappNumber} onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })} />
            </div>
            <div>
              <Label>Email Address</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label>City</Label>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </div>
            <div>
              <Label>State</Label>
              <Input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </div>
            <div>
              <Label>Lead Source *</Label>
              <Select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Next Follow-up Date</Label>
              <Input type="date" value={form.nextFollowupDate} onChange={(e) => setForm({ ...form, nextFollowupDate: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>Conversation Notes</Label>
            <Textarea value={form.conversationNotes} onChange={(e) => setForm({ ...form, conversationNotes: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Save Lead</Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Lead Follow-up Modal */}
      <Dialog
        open={Boolean(editLead)}
        onClose={() => setEditLead(null)}
        title={editLead ? `Update Lead · ${editLead.leadCode}` : 'Update Lead'}
      >
        <form onSubmit={handleSaveEditLead} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Next Follow-up Date</Label>
              <Input
                type="date"
                value={editForm.nextFollowupDate}
                onChange={(e) => setEditForm({ ...editForm, nextFollowupDate: e.target.value })}
              />
            </div>
            {(user?.role === 'admin' || user?.role === 'employee') && (
              <div>
                <Label>Assigned Employee</Label>
                <Select
                  value={editForm.assignedEmployeeUid}
                  onChange={(e) =>
                    setEditForm({ ...editForm, assignedEmployeeUid: e.target.value })
                  }
                >
                  <option value="">Unassigned</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.uid}>
                      {e.fullName} ({e.designation})
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <div>
            <Label>Conversation Notes</Label>
            <Textarea
              value={editForm.conversationNotes}
              onChange={(e) => setEditForm({ ...editForm, conversationNotes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditLead(null)}>Cancel</Button>
            <Button type="submit">Save Lead Update</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
