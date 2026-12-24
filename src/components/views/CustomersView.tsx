import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, FileDown, Plus, Search } from 'lucide-react';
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
  triggerStorageFileDownload,
  tsToIso,
  updateRecord,
} from '../../lib/crmStore.ts';
import { formatDate, formatINR } from '../../lib/utils.ts';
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

type DetailTab = 'overview' | 'reports' | 'documents' | 'payments' | 'disputes';

export function CustomersView({ initialSearch = '' }: { initialSearch?: string }) {
  const { user, notify } = useAuth();
  const [customers, setCustomers] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [followups, setFollowups] = useState<any[]>([]);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [detailData, setDetailData] = useState<{
    reports: any[];
    accounts: any[];
    documents: any[];
    payments: any[];
    subscriptions: any[];
    disputes: any[];
    bureauUpdates: any[];
  }>({
    reports: [],
    accounts: [],
    documents: [],
    payments: [],
    subscriptions: [],
    disputes: [],
    bureauUpdates: [],
  });
  const [detailLoading, setDetailLoading] = useState(false);
  const [followupText, setFollowupText] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    mobile: '',
    whatsappNumber: '',
    email: '',
    dob: '',
    panNumber: '',
    address: '',
    state: 'Andhra Pradesh',
    district: '',
    city: '',
    pinCode: '',
    occupation: '',
    employmentType: 'Salaried',
    customerSource: 'Direct',
    assignedPartnerId: '',
    assignedEmployeeUid: '',
    notes: '',
  });

  const [editForm, setEditForm] = useState({
    id: '',
    fullName: '',
    mobile: '',
    whatsappNumber: '',
    address: '',
    state: '',
    district: '',
    city: '',
    pinCode: '',
    occupation: '',
    employmentType: 'Salaried',
    assignedPartnerId: '',
    assignedEmployeeUid: '',
    notes: '',
  });

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  const loadAll = async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const custConstraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('ownerUid', '==', user.uid)];

      const rows = await listCollection('customers', custConstraints);
      setCustomers(
        [...rows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)))
      );

      if (isStaff) {
        const [pRows, eRows, fRows] = await Promise.all([
          listCollection('partners').catch(() => []),
          listCollection('employees').catch(() => []),
          listCollection('followups').catch(() => []),
        ]);
        setPartners(pRows);
        setEmployees(eRows);
        setFollowups(fRows);
      } else if (user.role === 'partner') {
        const fRows = await listCollection('followups', [where('partnerUid', '==', user.uid)]).catch(
          () => []
        );
        setFollowups(fRows);
      }
    } catch (err: any) {
      notify(err.message || 'Could not load customers.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [user?.uid, user?.role]);

  const openCustomerDetail = async (c: any) => {
    setSelectedCustomer(c);
    setDetailTab('overview');
    setDetailLoading(true);
    try {
      const baseWhere =
        user?.role === 'partner' && user?.uid
          ? [where('partnerUid', '==', user.uid), where('customerId', '==', c.id)]
          : [where('customerId', '==', c.id)];

      const [reports, accounts, documents, payments, subscriptions, disputes, bureauUpdates] = await Promise.all([
        listCollection('credit_reports', baseWhere).catch(() => []),
        listCollection('credit_accounts', baseWhere).catch(() => []),
        listCollection('customer_documents', baseWhere).catch(() => []),
        listCollection('payments', baseWhere).catch(() => []),
        listCollection('subscriptions', baseWhere).catch(() => []),
        listCollection('disputes', baseWhere).catch(() => []),
        listCollection('bureau_dispute_updates', baseWhere).catch(() => []),
      ]);
      setDetailData({
        reports,
        accounts,
        documents,
        payments,
        subscriptions,
        disputes,
        bureauUpdates: [...bureauUpdates].sort((a, b) =>
          String(b.statusDate || '').localeCompare(String(a.statusDate || ''))
        ),
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const openEditModal = (c: any) => {
    setEditForm({
      id: c.id,
      fullName: c.fullName || '',
      mobile: c.mobile || '',
      whatsappNumber: c.whatsappNumber || '',
      address: c.address || '',
      state: c.state || '',
      district: c.district || '',
      city: c.city || '',
      pinCode: c.pinCode || '',
      occupation: c.occupation || '',
      employmentType: c.employmentType || 'Salaried',
      assignedPartnerId: c.partnerId || '',
      assignedEmployeeUid: c.assignedEmployeeUid || '',
      notes: c.notes || '',
    });
    setEditOpen(true);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (c.customerCode || '').toLowerCase().includes(q) ||
        (c.fullName || '').toLowerCase().includes(q) ||
        (c.mobile || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (c.panMasked || '').toLowerCase().includes(q)
      );
    });
  }, [customers, search, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (user.role === 'partner' && user.partnerStatus !== 'active') {
      notify('Your Partner account must be approved by Admin before registering customers.', 'error');
      return;
    }

    try {
      const cleanEmail = form.email.trim().toLowerCase();
      const cleanMobile = form.mobile.replace(/\s+/g, '');
      const dup = customers.find(
        (c) => c.mobile === cleanMobile || (c.email || '').toLowerCase() === cleanEmail
      );
      if (dup) {
        notify(`Duplicate customer detected (${dup.customerCode}: ${dup.fullName}).`, 'error');
        return;
      }

      const kyc = await secureServerPost<{ panMasked: string; mobile: string }>(
        '/api/secure/validate-kyc',
        {
          panNumber: form.panNumber,
          mobile: cleanMobile,
        }
      );

      const id = cleanId('CUST');
      const customerCode = `MSI-CUST-${Math.floor(10000 + Math.random() * 89999)}`;
      const chosenPartner = partners.find((p) => p.id === form.assignedPartnerId);
      const partnerId =
        user.role === 'partner' ? user.partnerId || user.uid : chosenPartner?.id || '';
      const partnerUid =
        user.role === 'partner' ? user.uid : chosenPartner?.ownerUid || '';

      await createRecord('customers', id, {
        customerCode,
        ownerUid: '',
        partnerId: clampStr(partnerId, 128),
        partnerUid: clampStr(partnerUid, 128),
        assignedEmployeeUid: clampStr(
          form.assignedEmployeeUid || (user.role === 'employee' ? user.uid : ''),
          128
        ),
        fullName: clampStr(form.fullName, 120),
        mobile: clampStr(kyc.mobile || cleanMobile, 20),
        whatsappNumber: clampStr(form.whatsappNumber || cleanMobile, 20),
        email: clampStr(cleanEmail, 160),
        dob: clampStr(form.dob, 20),
        panMasked: clampStr(kyc.panMasked, 20),
        address: clampStr(form.address, 300),
        state: clampStr(form.state, 80),
        district: clampStr(form.district, 80),
        city: clampStr(form.city, 80),
        pinCode: clampStr(form.pinCode, 12),
        occupation: clampStr(form.occupation, 80),
        employmentType: clampStr(form.employmentType, 40),
        customerSource: clampStr(
          user.role === 'partner' ? 'Partner' : form.customerSource,
          64
        ),
        registrationDate: new Date().toISOString().slice(0, 10),
        status: 'active',
        notes: clampStr(form.notes, 2000),
        consentAccepted: true,
        isDemo: false,
      });

      await appendAuditLog({
        action: 'CREATE_CUSTOMER',
        entityType: 'customers',
        entityId: id,
        userRole: user.role,
        summary: `Registered customer ${form.fullName} (${customerCode})`,
      });

      await createNotification({
        targetRole: 'admin',
        eventType: 'Customer Created',
        title: `New Customer Registered (${customerCode})`,
        message: `${form.fullName} registered by ${user.fullName}.`,
      }).catch(() => {});

      notify(`Customer ${customerCode} registered in Firestore.`);
      setCreateOpen(false);
      setForm({
        fullName: '',
        mobile: '',
        whatsappNumber: '',
        email: '',
        dob: '',
        panNumber: '',
        address: '',
        state: 'Andhra Pradesh',
        district: '',
        city: '',
        pinCode: '',
        occupation: '',
        employmentType: 'Salaried',
        customerSource: 'Direct',
        assignedPartnerId: '',
        assignedEmployeeUid: '',
        notes: '',
      });
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Registration failed', 'error');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm.id) return;
    try {
      const isStaff = user?.role === 'admin' || user?.role === 'employee';
      const updates: Record<string, any> = {
        mobile: clampStr(editForm.mobile.replace(/\s+/g, ''), 20),
        whatsappNumber: clampStr(editForm.whatsappNumber, 20),
        city: clampStr(editForm.city, 80),
        district: clampStr(editForm.district, 80),
        state: clampStr(editForm.state, 80),
        address: clampStr(editForm.address, 300),
        occupation: clampStr(editForm.occupation, 80),
        notes: clampStr(editForm.notes, 2000),
      };

      if (isStaff) {
        const chosenPartner = partners.find((p) => p.id === editForm.assignedPartnerId);
        updates.fullName = clampStr(editForm.fullName, 120);
        updates.pinCode = clampStr(editForm.pinCode, 12);
        updates.employmentType = clampStr(editForm.employmentType, 40);
        updates.assignedEmployeeUid = clampStr(editForm.assignedEmployeeUid, 128);
        updates.partnerId = clampStr(chosenPartner?.id || '', 128);
        updates.partnerUid = clampStr(chosenPartner?.ownerUid || '', 128);
      }

      await updateRecord('customers', editForm.id, updates);
      await appendAuditLog({
        action: 'UPDATE_CUSTOMER_PROFILE',
        entityType: 'customers',
        entityId: editForm.id,
        userRole: user?.role || 'staff',
        summary: `Updated customer profile fields`,
      });
      notify('Customer profile updated.');
      setEditOpen(false);
      if (selectedCustomer?.id === editForm.id) {
        setSelectedCustomer((prev: any) => (prev ? { ...prev, ...updates } : prev));
      }
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not update customer profile.', 'error');
    }
  };

  const updateCustomerStatus = async (c: any, nextStatus: string) => {
    try {
      await updateRecord('customers', c.id, { status: nextStatus });
      await appendAuditLog({
        action: 'UPDATE_CUSTOMER_STATUS',
        entityType: 'customers',
        entityId: c.id,
        userRole: user?.role || 'staff',
        summary: `Changed status of ${c.customerCode} to ${nextStatus}`,
      });
      notify('Customer status updated.');
      setSelectedCustomer((prev: any) => (prev ? { ...prev, status: nextStatus } : prev));
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Update failed', 'error');
    }
  };

  const addCommunicationLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !followupText.trim() || !user?.uid) return;
    try {
      const fId = cleanId('FUP');
      await createRecord('followups', fId, {
        customerId: selectedCustomer.id,
        customerUid: clampStr(selectedCustomer.ownerUid || '', 128),
        partnerUid: clampStr(selectedCustomer.partnerUid || '', 128),
        followupType: 'Call',
        scheduledDate: new Date().toISOString().slice(0, 10),
        status: 'completed',
        conversationSummary: clampStr(followupText.trim(), 2000),
        createdByUid: user.uid,
      });
      setFollowupText('');
      notify('Communication log saved.');
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not save communication note.', 'error');
    }
  };

  const customerFollowups = selectedCustomer
    ? followups.filter((f) => f.customerId === selectedCustomer.id)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <Input
              className="pl-9"
              placeholder="Search by Customer ID, Name, Mobile, Email, City..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="w-44"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="in_analysis">In Analysis</option>
            <option value="dispute_in_progress">Dispute In Progress</option>
            <option value="completed">Completed</option>
            <option value="on_hold">On Hold</option>
          </Select>
        </div>

        {(user?.role === 'admin' || user?.role === 'employee' || user?.role === 'partner') && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Register Customer</span>
          </Button>
        )}
      </div>

      <Card accent="blue">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Customer ID</Th>
                <Th>Full Name</Th>
                <Th>Mobile / Email</Th>
                <Th>PAN (Masked)</Th>
                <Th>Location</Th>
                <Th>Source</Th>
                <Th>Status</Th>
                <Th>Registered</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-blue-50/40 transition-colors">
                  <Td className="font-mono text-xs font-bold text-blue-800">{c.customerCode}</Td>
                  <Td>
                    <p className="font-medium text-slate-900">{c.fullName}</p>
                    <p className="text-xs text-slate-500">{c.employmentType || 'Individual'}</p>
                  </Td>
                  <Td>
                    <p className="font-mono text-xs">{c.mobile}</p>
                    <p className="text-xs text-slate-500">{c.email}</p>
                  </Td>
                  <Td className="font-mono text-xs">{c.panMasked || '—'}</Td>
                  <Td className="text-xs">
                    {[c.city, c.state].filter(Boolean).join(', ') || '—'}
                  </Td>
                  <Td className="text-xs">{c.customerSource || 'Direct'}</Td>
                  <Td>
                    <StatusText status={c.status} />
                  </Td>
                  <Td className="font-mono text-xs">{formatDate(c.registrationDate)}</Td>
                  <Td className="text-right space-x-1.5 whitespace-nowrap">
                    {(user?.role === 'admin' || user?.role === 'employee' || user?.role === 'partner') && (
                      <Button size="sm" variant="ghost" onClick={() => openEditModal(c)}>
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => openCustomerDetail(c)}>
                      360° Profile
                    </Button>
                  </Td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <Td colSpan={9 as any} className="text-center py-8 text-xs text-slate-500">
                    No customer records match your filter. Click &quot;Register Customer&quot; to add
                    a client.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* Register Customer Modal */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register New Customer"
        subtitle="Unique Customer ID with server-side PAN masking & duplicate mobile/email checks."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Full Name *</Label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>
            <div>
              <Label>Mobile Number *</Label>
              <Input
                required
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
              />
            </div>
            <div>
              <Label>WhatsApp Number</Label>
              <Input
                value={form.whatsappNumber}
                onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
              />
            </div>
            <div>
              <Label>Email Address *</Label>
              <Input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <Label>Date of Birth</Label>
              <Input
                type="date"
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
              />
            </div>
            <div>
              <Label>PAN Number</Label>
              <Input
                placeholder="ABCDE1234F"
                value={form.panNumber}
                onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <Label>State</Label>
              <Input
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
              />
            </div>
            <div>
              <Label>District</Label>
              <Input
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
              />
            </div>
            <div>
              <Label>City</Label>
              <Input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
              />
            </div>
            <div>
              <Label>PIN Code</Label>
              <Input
                value={form.pinCode}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
              />
            </div>
            <div>
              <Label>Occupation</Label>
              <Input
                value={form.occupation}
                onChange={(e) => setForm({ ...form, occupation: e.target.value })}
              />
            </div>
            <div>
              <Label>Employment Type</Label>
              <Select
                value={form.employmentType}
                onChange={(e) => setForm({ ...form, employmentType: e.target.value })}
              >
                <option value="Salaried">Salaried</option>
                <option value="Self-Employed">Self-Employed</option>
                <option value="Business">Business</option>
                <option value="Professional">Professional</option>
              </Select>
            </div>
            <div>
              <Label>Customer Source</Label>
              <Select
                value={form.customerSource}
                onChange={(e) => setForm({ ...form, customerSource: e.target.value })}
              >
                <option value="Direct">Direct</option>
                <option value="Website">Website</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Partner">Partner</option>
                <option value="Referral">Referral</option>
                <option value="Google">Google</option>
              </Select>
            </div>
            {(user?.role === 'admin' || user?.role === 'employee') && (
              <>
                <div>
                  <Label>Assigned Partner</Label>
                  <Select
                    value={form.assignedPartnerId}
                    onChange={(e) => setForm({ ...form, assignedPartnerId: e.target.value })}
                  >
                    <option value="">Direct (No Partner)</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.firmName} ({p.partnerCode})
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label>Assigned Employee</Label>
                  <Select
                    value={form.assignedEmployeeUid}
                    onChange={(e) => setForm({ ...form, assignedEmployeeUid: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.uid}>
                        {e.fullName} ({e.designation})
                      </option>
                    ))}
                  </Select>
                </div>
              </>
            )}
          </div>
          <div>
            <Label>Full Address</Label>
            <Input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div>
            <Label>Internal Advisory Notes</Label>
            <Input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Customer Modal */}
      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Customer Profile"
        subtitle="Update contact, location, assignment, and internal advisory notes."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(user?.role === 'admin' || user?.role === 'employee') && (
              <div>
                <Label>Full Name</Label>
                <Input
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                />
              </div>
            )}
            <div>
              <Label>Mobile Number *</Label>
              <Input
                required
                value={editForm.mobile}
                onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
              />
            </div>
            <div>
              <Label>WhatsApp Number</Label>
              <Input
                value={editForm.whatsappNumber}
                onChange={(e) => setEditForm({ ...editForm, whatsappNumber: e.target.value })}
              />
            </div>
            <div>
              <Label>City</Label>
              <Input
                value={editForm.city}
                onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
              />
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
            <div>
              <Label>Occupation</Label>
              <Input
                value={editForm.occupation}
                onChange={(e) => setEditForm({ ...editForm, occupation: e.target.value })}
              />
            </div>
            {(user?.role === 'admin' || user?.role === 'employee') && (
              <>
                <div>
                  <Label>Employment Type</Label>
                  <Select
                    value={editForm.employmentType}
                    onChange={(e) => setEditForm({ ...editForm, employmentType: e.target.value })}
                  >
                    <option value="Salaried">Salaried</option>
                    <option value="Self-Employed">Self-Employed</option>
                    <option value="Business">Business</option>
                    <option value="Professional">Professional</option>
                  </Select>
                </div>
                <div>
                  <Label>Assigned Partner</Label>
                  <Select
                    value={editForm.assignedPartnerId}
                    onChange={(e) =>
                      setEditForm({ ...editForm, assignedPartnerId: e.target.value })
                    }
                  >
                    <option value="">Direct (No Partner)</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.firmName} ({p.partnerCode})
                      </option>
                    ))}
                  </Select>
                </div>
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
              </>
            )}
          </div>
          <div>
            <Label>Address</Label>
            <Input
              value={editForm.address}
              onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
            />
          </div>
          <div>
            <Label>Internal Advisory Notes</Label>
            <Textarea
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Dialog>

      {/* 360° Customer Detail Modal */}
      <Dialog
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={
          selectedCustomer
            ? `${selectedCustomer.fullName} (${selectedCustomer.customerCode})`
            : 'Customer Profile'
        }
        subtitle="360° Customer Advisory View — Reports, KYC Documents, Payments & Disputes"
        maxWidth="max-w-4xl"
      >
        {selectedCustomer && (
          <div className="space-y-4 text-sm">
            {/* Detail Section Tabs */}
            <div className="flex items-center gap-1.5 flex-wrap border-b border-slate-200 pb-3">
              {(
                [
                  { id: 'overview', label: 'Overview & Notes' },
                  { id: 'reports', label: `Reports & Loans (${detailData.reports.length})` },
                  { id: 'documents', label: `Documents (${detailData.documents.length})` },
                  { id: 'payments', label: `Payments & Plan (${detailData.payments.length})` },
                  { id: 'disputes', label: `Disputes (${detailData.disputes.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    detailTab === t.id
                      ? 'bg-blue-800 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-blue-50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <p className="text-xs text-slate-500">Mobile / WhatsApp</p>
                    <p className="font-mono text-xs font-medium">{selectedCustomer.mobile}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Email</p>
                    <p className="text-xs font-medium">{selectedCustomer.email}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Masked PAN</p>
                    <p className="font-mono text-xs font-semibold">
                      {selectedCustomer.panMasked || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Location</p>
                    <p className="text-xs">
                      {[selectedCustomer.city, selectedCustomer.district, selectedCustomer.state]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Occupation</p>
                    <p className="text-xs">
                      {selectedCustomer.occupation || '—'} ({selectedCustomer.employmentType})
                    </p>
                  </div>
                  {(user?.role === 'admin' || user?.role === 'employee') && (
                    <div>
                      <Label>Update Case Status</Label>
                      <Select
                        value={selectedCustomer.status}
                        onChange={(e) => updateCustomerStatus(selectedCustomer, e.target.value)}
                      >
                        <option value="active">Active</option>
                        <option value="in_analysis">In Analysis</option>
                        <option value="dispute_in_progress">Dispute In Progress</option>
                        <option value="completed">Completed</option>
                        <option value="on_hold">On Hold</option>
                        <option value="inactive">Inactive</option>
                      </Select>
                    </div>
                  )}
                </div>

                {selectedCustomer.notes && (
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-1">Profile Notes</p>
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-3">
                      {selectedCustomer.notes}
                    </p>
                  </div>
                )}

                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">
                    Communication History ({customerFollowups.length})
                  </p>
                  <div className="space-y-2 max-h-40 overflow-y-auto mb-3">
                    {customerFollowups.map((f: any) => (
                      <div key={f.id} className="border border-slate-100 rounded p-2.5 text-xs">
                        <div className="flex justify-between text-slate-400 font-mono mb-1">
                          <span>{f.followupType}</span>
                          <span>{f.scheduledDate}</span>
                        </div>
                        <p className="text-slate-700">{f.conversationSummary}</p>
                      </div>
                    ))}
                    {customerFollowups.length === 0 && (
                      <p className="text-xs text-slate-500">No communication notes logged yet.</p>
                    )}
                  </div>
                  {(user?.role === 'admin' || user?.role === 'employee') && (
                    <form onSubmit={addCommunicationLog} className="flex gap-2">
                      <Textarea
                        className="min-h-[44px]"
                        placeholder="Add call or advisory communication summary..."
                        value={followupText}
                        onChange={(e) => setFollowupText(e.target.value)}
                      />
                      <Button type="submit" size="sm">
                        Log Note
                      </Button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'reports' && (
              <div className="space-y-4">
                {detailLoading ? (
                  <p className="text-xs text-slate-500">Loading reports...</p>
                ) : (
                  <>
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Uploaded Credit Reports ({detailData.reports.length})
                      </p>
                      {detailData.reports.map((r) => (
                        <div
                          key={r.id}
                          className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-900">
                              {r.reportCode} · {r.bureauName} (v{r.versionNumber})
                            </p>
                            <p className="text-slate-500">
                              Ref: {r.referenceNumber} · Date: {formatDate(r.reportDate)}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-bold text-blue-900">
                              Score: {r.creditScore ?? '—'}
                            </span>
                            {r.storagePath && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  triggerStorageFileDownload(r.storagePath, r.fileName).catch((err: any) =>
                                    notify(err.message || 'Download failed', 'error')
                                  )
                                }
                              >
                                <FileDown className="w-3.5 h-3.5" /> PDF
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                      {detailData.reports.length === 0 && (
                        <p className="text-xs text-slate-500">No reports uploaded yet.</p>
                      )}
                    </div>
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <p className="text-xs font-semibold text-slate-700">
                        Captured Loan Tradelines ({detailData.accounts.length})
                      </p>
                      {detailData.accounts.map((a) => (
                        <div
                          key={a.id}
                          className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-900">
                              {a.bankName} ({a.accountNumberMasked})
                            </p>
                            <p className="text-slate-500">
                              {a.accountCategory} · {a.accountStatus}
                            </p>
                          </div>
                          <span className="font-mono text-rose-700 font-semibold">
                            Overdue: {formatINR(a.overdueAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {detailTab === 'documents' && (
              <div className="space-y-2">
                {detailData.documents.map((d) => (
                  <div
                    key={d.id}
                    className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">{d.title}</p>
                      <p className="text-slate-500">
                        {d.documentType} · Uploaded by {d.uploadedByRole}
                      </p>
                    </div>
                    <StatusText status={d.verificationStatus} />
                  </div>
                ))}
                {detailData.documents.length === 0 && (
                  <p className="text-xs text-slate-500">No customer documents uploaded yet.</p>
                )}
              </div>
            )}

            {detailTab === 'payments' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Active Subscriptions ({detailData.subscriptions.length})
                  </p>
                  {detailData.subscriptions.map((s) => (
                    <div
                      key={s.id}
                      className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {s.packageName} ({s.subscriptionCode})
                        </p>
                        <p className="text-slate-500">
                          {s.startDate} to {s.expiryDate}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold">{formatINR(s.totalAmount)}</p>
                        <StatusText status={s.paymentStatus} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700">
                    Payments ({detailData.payments.length})
                  </p>
                  {detailData.payments.map((p) => (
                    <div
                      key={p.id}
                      className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-mono font-semibold text-slate-900">
                          {p.paymentCode} · {p.paymentMode}
                        </p>
                        <p className="text-slate-500">
                          Ref: {p.transactionReference} · {formatDate(p.paymentDate)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold">{formatINR(p.totalAmount)}</p>
                        <StatusText status={p.verificationStatus} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailTab === 'disputes' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Daily 4-Bureau Dispute Status Log ({detailData.bureauUpdates.length})
                  </p>
                  {detailData.bureauUpdates.map((u) => (
                    <div
                      key={u.id}
                      className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {formatDate(u.statusDate)} · {u.bureauName}
                          {u.referenceNumber ? ` (Ref: ${u.referenceNumber})` : ''}
                        </p>
                        <p className="text-slate-600 mt-0.5">{u.remarks}</p>
                      </div>
                      <StatusText status={u.disputeStatus} />
                    </div>
                  ))}
                  {detailData.bureauUpdates.length === 0 && (
                    <p className="text-xs text-slate-500">No daily 4-bureau status updates logged yet.</p>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700">
                    Individual Dispute Cases ({detailData.disputes.length})
                  </p>
                  {detailData.disputes.map((d) => (
                    <div
                      key={d.id}
                      className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {d.disputeCode} · {d.bureauName} — {d.bankName}
                        </p>
                        <p className="text-slate-500">
                          {d.disputeCategory} · Acct {d.loanAccountMasked}
                        </p>
                      </div>
                      <StatusText status={d.status} />
                    </div>
                  ))}
                  {detailData.disputes.length === 0 && (
                    <p className="text-xs text-slate-500">No disputes filed for this customer yet.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
