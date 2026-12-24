import React, { useEffect, useState } from 'react';
import { Download, FilePlus, Plus } from 'lucide-react';
import { doc, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import {
  appendAuditLog,
  clampStr,
  cleanId,
  clearDemoRecords,
  createNotification,
  createRecord,
  getStorageFileDownloadUrl,
  listCollection,
  secureServerGet,
  secureServerPost,
  tsToIso,
  updateRecord,
  uploadFileToFirebaseStorage,
} from '../../lib/crmStore.ts';
import { exportRowsToCSV, exportRowsToExcel, exportRowsToPDF } from '../../lib/exporters.ts';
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

// ==================== DOCUMENTS VAULT ====================

export function DocumentsView() {
  const { user, notify } = useAuth();
  const [docs, setDocs] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [customerId, setCustomerId] = useState('');
  const [documentType, setDocumentType] = useState('NOC');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const load = async () => {
    if (!user?.uid) return;
    try {
      const isStaff = user.role === 'admin' || user.role === 'employee';
      const constraints = isStaff
        ? []
        : user.role === 'partner'
        ? [where('partnerUid', '==', user.uid)]
        : [where('customerId', '==', user.customerId || user.uid)];

      const rows = await listCollection('customer_documents', constraints);
      setDocs([...rows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))));

      if (user.role !== 'customer') {
        const custConstraints = isStaff ? [] : [where('partnerUid', '==', user.uid)];
        const custs = await listCollection('customers', custConstraints).catch(() => []);
        setCustomers(custs);
      }
    } catch (e: any) {
      notify(e.message || 'Could not load documents', 'error');
    }
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role, user?.customerId]);

  const custMap = new Map(customers.map((c) => [c.id, c]));

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    const targetCustId = user.role === 'customer' ? user.customerId || user.uid : customerId;
    const targetCust = custMap.get(targetCustId);
    if (!targetCustId) {
      notify('Select a customer.', 'error');
      return;
    }

    setBusy(true);
    try {
      let storagePath = '';
      let fileName = '';
      if (file) {
        const folderOwner =
          user.role === 'customer' ? user.uid : targetCust?.ownerUid || targetCustId;
        const up = await uploadFileToFirebaseStorage({
          folder: 'customer_documents',
          customerUidOrId: folderOwner,
          partnerUid: targetCust?.partnerUid || (user.role === 'partner' ? user.uid : ''),
          file,
        });
        storagePath = up.storagePath;
        fileName = up.fileName;
      }

      const id = cleanId('DOC');
      await createRecord('customer_documents', id, {
        customerId: targetCustId,
        customerUid: clampStr(
          user.role === 'customer' ? user.uid : targetCust?.ownerUid || '',
          128
        ),
        partnerUid: clampStr(
          user.role === 'partner' ? user.uid : targetCust?.partnerUid || '',
          128
        ),
        uploadedByUid: user.uid,
        uploadedByRole: user.role,
        documentType: clampStr(documentType, 64),
        title: clampStr(title, 160),
        fileName: clampStr(fileName, 200),
        storagePath: clampStr(storagePath, 400),
        verificationStatus: 'pending',
        allowCustomerDownload: user.role === 'customer',
        isDemo: false,
      });

      notify('Document uploaded securely to Firebase Storage.');
      setUploadOpen(false);
      setTitle('');
      setFile(null);
      load();
    } catch (e: any) {
      notify(e.message || 'Upload failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const verifyDoc = async (docRow: any, verificationStatus: string, allowCustomerDownload: boolean) => {
    try {
      await updateRecord('customer_documents', docRow.id, {
        verificationStatus,
        allowCustomerDownload,
      });
      if (docRow.customerUid) {
        await createNotification({
          userUid: docRow.customerUid,
          targetRole: 'customer',
          eventType: 'Document Verified',
          title: `Document Verified: ${docRow.title}`,
          message: `Your ${docRow.documentType} has been verified and approved by your advisor.`,
        }).catch(() => {});
      }
      notify('Document status updated.');
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const downloadDoc = async (docRow: any) => {
    try {
      if (
        user?.role === 'customer' &&
        !docRow.allowCustomerDownload &&
        docRow.uploadedByUid !== user.uid
      ) {
        notify('Advisor download approval is pending for this document.', 'error');
        return;
      }
      if (!docRow.storagePath) {
        notify(`Record ${docRow.title}: no attachment file present.`);
        return;
      }
      const url = await getStorageFileDownloadUrl(docRow.storagePath);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
      notify(e.message || 'Download failed', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Secure Document Vault</h2>
          <p className="text-xs text-slate-500">
            Authenticated KYC, NOC, Settlement Letters &amp; Supporting Proofs on Firebase Storage
          </p>
        </div>
        <Button onClick={() => setUploadOpen(true)}>
          <FilePlus className="w-4 h-4" /> Upload Document
        </Button>
      </div>

      <Card accent="indigo">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Title</Th>
                {user?.role !== 'customer' && <Th>Customer</Th>}
                <Th>Type</Th>
                <Th>Uploaded</Th>
                <Th>Verification</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="hover:bg-indigo-50/30 transition-colors">
                  <Td className="font-medium text-slate-900">{d.title}</Td>
                  {user?.role !== 'customer' && (
                    <Td className="text-xs">{custMap.get(d.customerId)?.fullName || d.customerId}</Td>
                  )}
                  <Td className="text-xs font-medium text-indigo-700">{d.documentType}</Td>
                  <Td className="font-mono text-xs">{formatDate(tsToIso(d.createdAt))}</Td>
                  <Td><StatusText status={d.verificationStatus} /></Td>
                  <Td className="text-right space-x-2 whitespace-nowrap">
                    {(user?.role === 'admin' || user?.role === 'employee') &&
                      d.verificationStatus === 'pending' && (
                        <Button size="sm" variant="emerald" onClick={() => verifyDoc(d, 'verified', true)}>
                          Verify &amp; Approve
                        </Button>
                      )}
                    <Button size="sm" variant="outline" onClick={() => downloadDoc(d)}>
                      <Download className="w-3.5 h-3.5 text-indigo-700" /> Download
                    </Button>
                  </Td>
                </tr>
              ))}
              {docs.length === 0 && (
                <tr>
                  <Td colSpan={6 as any} className="text-center py-8 text-xs text-slate-500">
                    No documents uploaded yet.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Document">
        <form onSubmit={handleUpload} className="space-y-3">
          {user?.role !== 'customer' && (
            <div>
              <Label>Customer *</Label>
              <Select required value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Select Customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.fullName} ({c.customerCode})</option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Document Type *</Label>
              <Select value={documentType} onChange={(e) => setDocumentType(e.target.value)}>
                <option value="PAN Card">PAN Card</option>
                <option value="Aadhaar">Aadhaar (Masked)</option>
                <option value="NOC">NOC Letter</option>
                <option value="Settlement Letter">Settlement Letter</option>
                <option value="Bank Statement">Bank Statement</option>
                <option value="Dispute Proof">Dispute Proof</option>
                <option value="Other">Other</option>
              </Select>
            </div>
            <div>
              <Label>Title *</Label>
              <Input required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Select File (PDF / Image)</Label>
            <Input type="file" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Uploading...' : 'Upload'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// ==================== TASKS & FOLLOWUPS VIEW ====================

const TASK_CATEGORIES = [
  'Customer Call',
  'Document Collection',
  'Report Analysis',
  'Dispute Preparation',
  'Bank Follow-up',
  'Bureau Follow-up',
  'Customer Follow-up',
  'Payment Follow-up',
  'Final Review',
];

export function TasksView() {
  const { user, notify } = useAuth();
  const [tasks, setTasks] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [completingTask, setCompletingTask] = useState<any>(null);
  const [completionNotes, setCompletionNotes] = useState('');

  const [form, setForm] = useState({
    title: '',
    category: 'Customer Call',
    customerId: '',
    assignedEmployeeUid: '',
    priority: 'medium',
    dueDate: new Date().toISOString().slice(0, 10),
    description: '',
  });

  const load = async () => {
    const [t, c, e] = await Promise.all([
      listCollection('tasks'),
      listCollection('customers').catch(() => []),
      listCollection('employees').catch(() => []),
    ]);
    setTasks([...t].sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '')));
    setCustomers(c);
    setEmployees(e);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const visibleTasks = statusFilter === 'all' ? tasks : tasks.filter((t) => t.status === statusFilter);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    try {
      const id = cleanId('TSK');
      const taskCode = `MSI-TSK-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('tasks', id, {
        taskCode,
        title: clampStr(form.title, 160),
        category: clampStr(form.category, 64),
        customerId: clampStr(form.customerId, 128),
        assignedEmployeeUid: clampStr(form.assignedEmployeeUid || user.uid, 128),
        priority: form.priority,
        dueDate: clampStr(form.dueDate, 20),
        status: 'pending',
        description: clampStr(form.description, 1500),
        completionNotes: '',
        createdByUid: user.uid,
        isDemo: false,
      });
      notify(`Task ${taskCode} assigned.`);
      setCreateOpen(false);
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const startTask = async (id: string) => {
    try {
      await updateRecord('tasks', id, { status: 'in_progress' });
      notify('Task moved to In Progress.');
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const submitCompletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingTask) return;
    try {
      await updateRecord('tasks', completingTask.id, {
        status: 'completed',
        completionNotes: clampStr(completionNotes || 'Completed via CRM workspace', 1000),
      });
      notify(`Task ${completingTask.taskCode} marked completed.`);
      setCompletingTask(null);
      setCompletionNotes('');
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Tasks &amp; Follow-up Queue</h2>
          <p className="text-xs text-slate-500">Track deadlines, overdue alerts, and team execution</p>
        </div>
        <div className="flex items-center gap-2">
          <Select className="w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
          </Select>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Assign Task
          </Button>
        </div>
      </div>

      <Card accent="amber">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Task Code</Th>
                <Th>Title &amp; Notes</Th>
                <Th>Category</Th>
                <Th>Priority</Th>
                <Th>Due Date</Th>
                <Th>Status</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {visibleTasks.map((t) => {
                const overdue = t.status !== 'completed' && t.dueDate < today;
                return (
                  <tr key={t.id} className="hover:bg-amber-50/35 transition-colors">
                    <Td className="font-mono text-xs font-bold text-amber-800">{t.taskCode}</Td>
                    <Td>
                      <p className="font-medium text-slate-900">{t.title}</p>
                      {(t.customerId || t.completionNotes) && (
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {t.customerId ? `${custMap.get(t.customerId)?.fullName || t.customerId}` : ''}
                          {t.customerId && t.completionNotes ? ' · ' : ''}
                          {t.completionNotes || ''}
                        </p>
                      )}
                    </Td>
                    <Td className="text-xs">{t.category}</Td>
                    <Td><StatusText status={t.priority} /></Td>
                    <Td className={`font-mono text-xs ${overdue ? 'text-rose-700 font-bold' : ''}`}>
                      {t.dueDate} {overdue ? '(Overdue)' : ''}
                    </Td>
                    <Td><StatusText status={t.status} /></Td>
                    <Td className="text-right space-x-1.5 whitespace-nowrap">
                      {t.status === 'pending' && (
                        <Button size="sm" variant="outline" onClick={() => startTask(t.id)}>
                          Start
                        </Button>
                      )}
                      {t.status !== 'completed' && (
                        <Button
                          size="sm"
                          variant="emerald"
                          onClick={() => {
                            setCompletingTask(t);
                            setCompletionNotes('');
                          }}
                        >
                          Mark Done
                        </Button>
                      )}
                    </Td>
                  </tr>
                );
              })}
              {visibleTasks.length === 0 && (
                <tr>
                  <Td colSpan={7 as any} className="text-center py-8 text-xs text-slate-500">
                    No tasks found in this status filter.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Assign New Task">
        <form onSubmit={handleCreate} className="space-y-3">
          <div><Label>Task Title *</Label><Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Category *</Label>
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {TASK_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <Label>Priority</Label>
              <Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </div>
            <div>
              <Label>Customer</Label>
              <Select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
                <option value="">General</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
              </Select>
            </div>
            <div>
              <Label>Assign Employee</Label>
              <Select value={form.assignedEmployeeUid} onChange={(e) => setForm({ ...form, assignedEmployeeUid: e.target.value })}>
                <option value="">Self / Unassigned</option>
                {employees.map((emp) => <option key={emp.id} value={emp.uid}>{emp.fullName} ({emp.designation})</option>)}
              </Select>
            </div>
            <div><Label>Due Date *</Label><Input required type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></div>
          </div>
          <div><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create Task</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(completingTask)}
        onClose={() => setCompletingTask(null)}
        title={`Complete Task ${completingTask?.taskCode || ''}`}
      >
        {completingTask && (
          <form onSubmit={submitCompletion} className="space-y-3">
            <p className="text-xs text-slate-600">{completingTask.title}</p>
            <div>
              <Label>Completion Notes / Summary *</Label>
              <Textarea
                required
                placeholder="Summarize call outcome, documents collected, or bureau follow-up reference..."
                value={completionNotes}
                onChange={(e) => setCompletionNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCompletingTask(null)}>Cancel</Button>
              <Button type="submit" variant="emerald">Save &amp; Complete</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

// ==================== SUPPORT TICKETS & NOTIFICATIONS ====================

export function TicketsView() {
  const { user, notify } = useAuth();
  const [tickets, setTickets] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ subject: '', category: 'Case Update', description: '', priority: 'medium' });

  const load = () => {
    if (!user?.uid) return;
    const isStaff = user.role === 'admin' || user.role === 'employee';
    const constraints = isStaff ? [] : [where('createdByUid', '==', user.uid)];
    listCollection('support_tickets', constraints)
      .then((rows) =>
        setTickets([...rows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))))
      )
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    try {
      const id = cleanId('TKT');
      const ticketNumber = `MSI-TKT-${Math.floor(10000 + Math.random() * 89999)}`;
      await createRecord('support_tickets', id, {
        ticketNumber,
        createdByUid: user.uid,
        creatorRole: user.role,
        subject: clampStr(form.subject, 180),
        category: clampStr(form.category, 64),
        priority: form.priority,
        status: 'Open',
        description: clampStr(form.description, 3000),
      });
      await createNotification({
        targetRole: 'admin',
        eventType: 'Support Ticket',
        title: `New Support Ticket ${ticketNumber}`,
        message: `${user.fullName} submitted: ${form.subject}`,
      }).catch(() => {});
      notify(`Support ticket ${ticketNumber} submitted.`);
      setCreateOpen(false);
      setForm({ subject: '', category: 'Case Update', description: '', priority: 'medium' });
      load();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const updateStatus = async (id: string, status: string) => {
    await updateRecord('support_tickets', id, { status });
    notify('Ticket status updated.');
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Support Desk Tickets</h2>
          <p className="text-xs text-slate-500">Customer &amp; Partner assistance requests</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" /> New Ticket
        </Button>
      </div>

      <Card accent="rose">
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>Ticket #</Th>
                <Th>Subject</Th>
                <Th>Category</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th>Created</Th>
                {(user?.role === 'admin' || user?.role === 'employee') && <Th className="text-right">Update</Th>}
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <Td className="font-mono text-xs font-semibold text-blue-900">{t.ticketNumber}</Td>
                  <Td>
                    <p className="font-medium text-slate-900">{t.subject}</p>
                    <p className="text-xs text-slate-500 max-w-md truncate">{t.description}</p>
                  </Td>
                  <Td className="text-xs">{t.category}</Td>
                  <Td><StatusText status={t.priority} /></Td>
                  <Td><StatusText status={t.status} /></Td>
                  <Td className="font-mono text-xs">{formatDate(tsToIso(t.createdAt))}</Td>
                  {(user?.role === 'admin' || user?.role === 'employee') && (
                    <Td className="text-right">
                      <Select
                        className="h-8 text-xs w-40 inline-block"
                        value={t.status}
                        onChange={(e) => updateStatus(t.id, e.target.value)}
                      >
                        <option value="Open">Open</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Waiting for Customer">Waiting for Customer</option>
                        <option value="Resolved">Resolved</option>
                        <option value="Closed">Closed</option>
                      </Select>
                    </Td>
                  )}
                </tr>
              ))}
              {tickets.length === 0 && (
                <tr><Td colSpan={7 as any} className="text-center py-8 text-xs text-slate-500">No support tickets found.</Td></tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Raise Support Ticket">
        <form onSubmit={handleCreate} className="space-y-3">
          <div><Label>Subject *</Label><Input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Category</Label>
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="Case Update">Case Update</option>
                <option value="Dispute Status">Dispute Status</option>
                <option value="Document Assistance">Document Assistance</option>
                <option value="Billing & Invoice">Billing &amp; Invoice</option>
                <option value="Technical">Technical</option>
              </Select>
            </div>
            <div>
              <Label>Priority</Label>
              <Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </Select>
            </div>
          </div>
          <div><Label>Description *</Label><Textarea required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Submit Ticket</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function NotificationsView() {
  const { user, notify } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');

  const load = () => {
    if (!user?.uid) return;
    const isStaff = user.role === 'admin' || user.role === 'employee';
    const constraints = isStaff ? [] : [where('userUid', '==', user.uid)];
    listCollection('notifications', constraints)
      .then((rows) =>
        setItems([...rows].sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))))
      )
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [user?.uid, user?.role]);

  const markRead = async (n: any) => {
    try {
      await updateRecord('notifications', n.id, { isRead: true });
      setItems((prev) => prev.map((it) => (it.id === n.id ? { ...it, isRead: true } : it)));
    } catch (e: any) {
      notify(e.message || 'Could not update notification', 'error');
    }
  };

  const unreadCount = items.filter((n) => !n.isRead).length;
  const visible = filterMode === 'unread' ? items.filter((n) => !n.isRead) : items;

  return (
    <Card accent="blue">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Notifications ({unreadCount} unread)</CardTitle>
        <div className="flex items-center gap-1.5">
          {(['all', 'unread'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                filterMode === mode ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {mode === 'all' ? 'All' : 'Unread'}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0 divide-y divide-slate-100">
        {visible.map((n) => (
          <div
            key={n.id}
            className={`px-5 py-3.5 flex items-start justify-between gap-4 text-sm ${
              n.isRead ? 'bg-white' : 'bg-blue-50/40'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                <p className="font-semibold text-slate-900">{n.title}</p>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {!n.isRead && (user?.role === 'admin' || user?.role === 'employee' || n.userUid === user?.uid) && (
                <Button size="sm" variant="outline" onClick={() => markRead(n)}>
                  Mark Read
                </Button>
              )}
              <span className="font-mono text-xs text-slate-400">
                {formatDate(tsToIso(n.createdAt))}
              </span>
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <p className="p-6 text-xs text-slate-500">No notifications recorded.</p>
        )}
      </CardContent>
    </Card>
  );
}

// ==================== 12 BUSINESS ANALYTICS REPORTS (+ PARTNER REPORTS) ====================

const REPORT_TYPES = [
  { id: 'customer_registration', label: 'Customer Registration Report' },
  { id: 'partner_performance', label: 'Partner Performance Report' },
  { id: 'employee_performance', label: 'Employee Performance Report' },
  { id: 'daily_sales', label: 'Daily Sales Report' },
  { id: 'monthly_revenue', label: 'Monthly Revenue Report' },
  { id: 'package_sales', label: 'Package Sales Report' },
  { id: 'pending_payment', label: 'Pending Payment Report' },
  { id: 'credit_analysis', label: 'Credit Analysis Report' },
  { id: 'dispute_tracking', label: 'Dispute Tracking Report' },
  { id: 'customer_service', label: 'Customer Service Report' },
  { id: 'commission_report', label: 'Commission Report' },
  { id: 'followup_report', label: 'Follow-up Report' },
];

const PARTNER_REPORT_TYPES = [
  { id: 'partner_customers', label: 'My Customer Portfolio Report' },
  { id: 'partner_leads', label: 'My Leads & Conversion Report' },
  { id: 'partner_commissions', label: 'My Commission Statement Report' },
  { id: 'partner_payments', label: 'My Customer Payments Report' },
];

export function BusinessReportsView() {
  const { user, notify } = useAuth();
  const isPartner = user?.role === 'partner';
  const availableTypes = isPartner ? PARTNER_REPORT_TYPES : REPORT_TYPES;
  const [selectedType, setSelectedType] = useState(
    isPartner ? 'partner_customers' : 'customer_registration'
  );
  const [reportData, setReportData] = useState<{ title: string; rows: any[] }>({ title: '', rows: [] });

  useEffect(() => {
    if (isPartner && !PARTNER_REPORT_TYPES.some((r) => r.id === selectedType)) {
      setSelectedType('partner_customers');
    } else if (!isPartner && !REPORT_TYPES.some((r) => r.id === selectedType)) {
      setSelectedType('customer_registration');
    }
  }, [isPartner]);

  useEffect(() => {
    if (!user?.uid) return;
    const build = async () => {
      try {
        const meta = availableTypes.find((r) => r.id === selectedType);
        const title = meta?.label || 'Business Report';
        let rows: any[] = [];

        if (isPartner) {
          if (selectedType === 'partner_customers') {
            const custs = await listCollection('customers', [where('partnerUid', '==', user.uid)]);
            rows = custs.map((c) => ({
              CustomerID: c.customerCode,
              Name: c.fullName,
              Mobile: c.mobile,
              City: c.city || '—',
              State: c.state || '—',
              Status: c.status,
              Registered: c.registrationDate,
            }));
          } else if (selectedType === 'partner_leads') {
            const lds = await listCollection('leads', [where('partnerUid', '==', user.uid)]);
            rows = lds.map((l) => ({
              LeadID: l.leadCode,
              Name: l.fullName,
              Mobile: l.mobile,
              Source: l.source,
              Status: l.status,
              NextFollowup: l.nextFollowupDate || '—',
            }));
          } else if (selectedType === 'partner_commissions') {
            const [ptrs, coms] = await Promise.all([
              listCollection('partners', [where('ownerUid', '==', user.uid)]),
              listCollection('partner_commissions', [where('partnerUid', '==', user.uid)]),
            ]);
            const pRec = ptrs[0];
            rows = coms.map((c) => ({
              CommissionID: c.commissionCode,
              BaseINR: c.baseAmount,
              RateOrFlat:
                pRec?.commissionType === 'fixed' || Number(c.commissionAmount) === Number(c.commissionRate)
                  ? `${formatINR(c.commissionRate)} (Fixed)`
                  : `${c.commissionRate}%`,
              EarnedINR: c.commissionAmount,
              Status: c.status,
              PayoutRef: c.payoutReference || '—',
            }));
          } else {
            const [pays, custs] = await Promise.all([
              listCollection('payments', [where('partnerUid', '==', user.uid)]),
              listCollection('customers', [where('partnerUid', '==', user.uid)]),
            ]);
            const cmap = new Map(custs.map((c) => [c.id, c.fullName]));
            rows = pays.map((p) => ({
              PaymentID: p.paymentCode,
              Customer: cmap.get(p.customerId) || p.customerId,
              Date: p.paymentDate,
              Mode: p.paymentMode,
              TotalINR: p.totalAmount,
              Status: p.verificationStatus,
            }));
          }
        } else if (selectedType === 'customer_registration') {
          const custs = await listCollection('customers');
          rows = custs.map((c) => ({
            CustomerID: c.customerCode,
            Name: c.fullName,
            Mobile: c.mobile,
            City: c.city || '—',
            State: c.state || '—',
            Source: c.customerSource || 'Direct',
            Status: c.status,
            Registered: c.registrationDate,
          }));
        } else if (selectedType === 'partner_performance') {
          const [ptrs, custs] = await Promise.all([
            listCollection('partners'),
            listCollection('customers'),
          ]);
          rows = ptrs.map((p) => ({
            PartnerID: p.partnerCode,
            Firm: p.firmName,
            Owner: p.fullName,
            KYC: p.kycStatus,
            Status: p.partnerStatus,
            Customers: custs.filter((c) => c.partnerId === p.id).length,
            CommissionTerms:
              p.commissionType === 'fixed'
                ? `${formatINR(p.commissionRate)} Fixed`
                : `${p.commissionRate}%`,
          }));
        } else if (selectedType === 'employee_performance') {
          const [emps, custs, tsks] = await Promise.all([
            listCollection('employees'),
            listCollection('customers'),
            listCollection('tasks'),
          ]);
          rows = emps.map((e) => ({
            Code: e.employeeCode,
            Name: e.fullName,
            Designation: e.designation,
            AssignedCustomers: custs.filter((c) => c.assignedEmployeeUid === e.uid).length,
            TasksDone: tsks.filter((t) => t.assignedEmployeeUid === e.uid && t.status === 'completed').length,
            Status: e.status,
          }));
        } else if (selectedType === 'daily_sales' || selectedType === 'monthly_revenue') {
          const pays = await listCollection('payments');
          rows = pays
            .filter((p) => p.verificationStatus === 'verified')
            .map((p) => ({
              PaymentID: p.paymentCode,
              Date: p.paymentDate,
              Mode: p.paymentMode,
              Taxable: p.amount,
              GST: p.gstAmount,
              TotalINR: p.totalAmount,
              Reference: p.transactionReference,
            }));
        } else if (selectedType === 'package_sales') {
          const subs = await listCollection('subscriptions');
          rows = subs.map((s) => ({
            Subscription: s.subscriptionCode,
            Package: s.packageName,
            TotalINR: s.totalAmount,
            PaymentStatus: s.paymentStatus,
            Start: s.startDate,
            Expiry: s.expiryDate,
          }));
        } else if (selectedType === 'pending_payment') {
          const pays = await listCollection('payments');
          rows = pays
            .filter((p) => p.verificationStatus === 'pending')
            .map((p) => ({
              PaymentID: p.paymentCode,
              Date: p.paymentDate,
              AmountINR: p.totalAmount,
              Mode: p.paymentMode,
              Ref: p.transactionReference,
            }));
        } else if (selectedType === 'credit_analysis') {
          const anls = await listCollection('report_analyses');
          rows = anls.map((a) => ({
            AnalysisID: a.analysisCode,
            AccountsReviewed: a.totalAccountsReviewed,
            ErrorsFound: a.totalErrorsIdentified,
            Status: a.status,
          }));
        } else if (selectedType === 'dispute_tracking') {
          const dsps = await listCollection('disputes');
          rows = dsps.map((d) => ({
            DisputeID: d.disputeCode,
            Bureau: d.bureauName,
            Bank: d.bankName,
            Category: d.disputeCategory,
            RefNo: d.referenceNumber || 'Pending',
            Status: d.status,
          }));
        } else if (selectedType === 'customer_service') {
          const tkts = await listCollection('support_tickets');
          rows = tkts.map((t) => ({
            TicketNo: t.ticketNumber,
            Subject: t.subject,
            Category: t.category,
            Priority: t.priority,
            Status: t.status,
          }));
        } else if (selectedType === 'commission_report') {
          const [coms, ptrs] = await Promise.all([
            listCollection('partner_commissions'),
            listCollection('partners').catch(() => []),
          ]);
          const pmap = new Map(ptrs.map((p) => [p.id, p]));
          rows = coms.map((c) => {
            const pRec = pmap.get(c.partnerId);
            const isFixed =
              pRec?.commissionType === 'fixed' || Number(c.commissionAmount) === Number(c.commissionRate);
            return {
              CommissionID: c.commissionCode,
              Partner: pRec?.firmName || c.partnerId,
              BaseINR: c.baseAmount,
              RateOrFlat: isFixed ? `${formatINR(c.commissionRate)} Fixed` : `${c.commissionRate}%`,
              EarnedINR: c.commissionAmount,
              Status: c.status,
              PayoutRef: c.payoutReference || '—',
            };
          });
        } else {
          const [fups, custs] = await Promise.all([
            listCollection('followups'),
            listCollection('customers').catch(() => []),
          ]);
          const cmap = new Map(custs.map((c) => [c.id, c.fullName]));
          rows = fups.map((f) => ({
            Customer: cmap.get(f.customerId) || f.customerId,
            Type: f.followupType,
            ScheduledDate: f.scheduledDate,
            Status: f.status,
            ConversationSummary: f.conversationSummary,
          }));
        }

        setReportData({ title, rows });
      } catch (e: any) {
        notify(e.message || 'Could not generate report', 'error');
      }
    };
    build();
  }, [selectedType, user?.uid, isPartner]);

  const headers = reportData.rows.length > 0 ? Object.keys(reportData.rows[0]) : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {isPartner ? 'Partner Reports & Exports' : 'Business Reports & Exports'}
          </h2>
          <p className="text-xs text-slate-500">Generate live Firestore reports in Excel, CSV, and PDF formats</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select className="w-64" value={selectedType} onChange={(e) => setSelectedType(e.target.value)}>
            {availableTypes.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </Select>
          <Button size="sm" variant="outline" onClick={() => exportRowsToCSV(reportData.title, reportData.rows, selectedType)}>
            <Download className="w-3.5 h-3.5 text-blue-700" /> CSV
          </Button>
          <Button size="sm" variant="emerald" onClick={() => exportRowsToExcel(reportData.title, reportData.rows, selectedType)}>
            <Download className="w-3.5 h-3.5" /> Excel
          </Button>
          <Button size="sm" onClick={() => exportRowsToPDF(reportData.title, reportData.rows, selectedType)}>
            <Download className="w-3.5 h-3.5" /> PDF
          </Button>
        </div>
      </div>

      <Card accent="spectrum">
        <CardHeader>
          <CardTitle>{reportData.title || 'Report Preview'} ({reportData.rows.length} rows)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                {headers.map((h) => <Th key={h}>{h}</Th>)}
              </tr>
            </thead>
            <tbody>
              {reportData.rows.map((row, idx) => (
                <tr key={idx}>
                  {headers.map((h) => (
                    <Td key={h} className="text-xs font-mono">
                      {String(row[h] ?? '—')}
                    </Td>
                  ))}
                </tr>
              ))}
              {reportData.rows.length === 0 && (
                <tr>
                  <Td className="text-center py-8 text-xs text-slate-500">
                    No database rows available for this report yet.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

// ==================== ADMIN SETTINGS, WEBSITE INTEGRATION, AUDIT LOGS & DEMO SANDBOX ====================

export function AdminSettingsView() {
  const { user, notify } = useAuth();
  const [settings, setSettings] = useState<any>({});
  const [audits, setAudits] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [webStatus, setWebStatus] = useState<any>(null);
  const [webEnquiries, setWebEnquiries] = useState<any[]>([]);
  const [importingId, setImportingId] = useState('');

  const load = async () => {
    const [settingDocs, a, u, ws, we] = await Promise.all([
      listCollection('system_settings').catch(() => []),
      listCollection('audit_logs').catch(() => []),
      listCollection('users').catch(() => []),
      secureServerGet('/api/secure/website-integration-status').catch(() => null),
      secureServerGet('/api/secure/website-enquiries').catch(() => ({ enquiries: [] })),
    ]);
    const map: Record<string, any> = {};
    settingDocs.forEach((s: any) => {
      map[s.sectionKey || s.id] = s.data || {};
    });
    setSettings(map);
    setAudits([...a].sort((x, y) => tsToIso(y.createdAt).localeCompare(tsToIso(x.createdAt))));
    setUsersList(u);
    setWebStatus(ws);
    setWebEnquiries(Array.isArray(we?.enquiries) ? we.enquiries : []);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const importWebsiteEnquiry = async (enq: any) => {
    if (!user?.uid || importingId) return;
    setImportingId(enq.id);
    try {
      const cleanMobile = String(enq.mobile || '').replace(/\D/g, '');
      const [existingLeads, existingCustomers] = await Promise.all([
        listCollection('leads', [where('mobile', '==', cleanMobile)]).catch(() => []),
        listCollection('customers', [where('mobile', '==', cleanMobile)]).catch(() => []),
      ]);
      if (existingLeads.length > 0 || existingCustomers.length > 0) {
        notify(
          `Duplicate mobile (${cleanMobile}) already exists in CRM ${
            existingCustomers.length > 0 ? 'Customers' : 'Leads'
          }. Marking synced.`,
          'error'
        );
        await secureServerPost(`/api/secure/website-enquiries/${enq.id}/mark-imported`, {
          leadId: existingLeads[0]?.id || existingCustomers[0]?.id || 'DUPLICATE',
        });
        await load();
        return;
      }

      const leadId = cleanId('LD');
      const leadCode = `MSI-LD-${Math.floor(10000 + Math.random() * 89999)}`;
      const today = new Date().toISOString().slice(0, 10);
      await createRecord('leads', leadId, {
        leadCode,
        partnerUid: '',
        assignedEmployeeUid: user.uid,
        createdByUid: user.uid,
        fullName: clampStr(enq.fullName, 120),
        mobile: clampStr(cleanMobile, 20),
        whatsappNumber: clampStr(enq.whatsappNumber || cleanMobile, 20),
        email: clampStr(enq.email || '', 160),
        city: clampStr(enq.city || '', 80),
        state: clampStr(enq.state || '', 80),
        source: clampStr(enq.source || 'Website (myscoreindia.co.in)', 64),
        nextFollowupDate: today,
        status: 'New Lead',
        conversationNotes: clampStr(
          [
            enq.packageInterest ? `Package Interest: ${enq.packageInterest}` : '',
            enq.notes || '',
            `Web Ref: ${enq.enquiryCode}`,
          ]
            .filter(Boolean)
            .join(' | '),
          2000
        ),
        convertedCustomerId: '',
        isDemo: false,
      });

      await secureServerPost(`/api/secure/website-enquiries/${enq.id}/mark-imported`, {
        leadId,
      });
      await appendAuditLog({
        action: 'IMPORT_WEBSITE_ENQUIRY',
        entityType: 'leads',
        entityId: leadId,
        userRole: user.role,
        summary: `Imported website enquiry ${enq.enquiryCode} -> CRM Lead ${leadCode}`,
      });
      notify(`Imported ${enq.fullName} into CRM Leads (${leadCode}).`);
      await load();
    } catch (e: any) {
      notify(e.message || 'Could not import website enquiry.', 'error');
    } finally {
      setImportingId('');
    }
  };

  const saveSection = async (key: string, value: any) => {
    if (!user?.uid) return;
    try {
      await setDoc(doc(db, 'system_settings', key), {
        sectionKey: key,
        data: value || {},
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      await appendAuditLog({
        action: 'UPDATE_SYSTEM_SETTINGS',
        entityType: 'system_settings',
        entityId: key,
        userRole: user.role,
      });
      notify(`Saved ${key} configuration.`);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const handleBackup = async () => {
    try {
      const cols = [
        'users',
        'partners',
        'employees',
        'customers',
        'leads',
        'service_packages',
        'subscriptions',
        'credit_reports',
        'credit_accounts',
        'report_analyses',
        'disputes',
        'customer_documents',
        'payments',
        'invoices',
        'partner_commissions',
        'tasks',
        'support_tickets',
      ];
      const entries = await Promise.all(cols.map(async (c) => [c, await listCollection(c).catch(() => [])]));
      const backup = {
        exportedAt: new Date().toISOString(),
        exportedBy: user?.email,
        collections: Object.fromEntries(entries),
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `myscoreindia_firestore_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Full Firestore JSON backup downloaded.');
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const toggleDemoSandbox = async (action: 'load' | 'clear') => {
    if (!user?.uid) return;
    setSandboxBusy(true);
    try {
      if (action === 'clear') {
        const count = await clearDemoRecords();
        notify(`Cleared ${count} UAT demo records from Firestore.`);
      } else {
        const res = await secureServerPost<{ customers: any[]; leads: any[] }>(
          '/api/secure/demo-dataset',
          {}
        );
        const batch = writeBatch(db);
        for (const c of res.customers) {
          const { id, ...rest } = c;
          batch.set(doc(db, 'customers', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const l of res.leads) {
          const { id, ...rest } = l;
          batch.set(doc(db, 'leads', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        notify('Loaded isolated UAT Demo Sandbox records into Firestore.');
      }
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setSandboxBusy(false);
    }
  };

  const toggleUserActive = async (u: any) => {
    try {
      await updateRecord('users', u.id, { isActive: !u.isActive });
      notify(`Account ${!u.isActive ? 'activated' : 'suspended'}.`);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };

  const gst = settings.gst_config || {};
  const prefixes = settings.prefixes || {};
  const company = settings.company_profile || {};

  return (
    <div className="space-y-6">
      <Card accent="spectrum">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle>UAT Demo Sandbox &amp; Data Backup</CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Production starts empty. Load isolated UAT sample records or export full Firestore backups.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="amber" disabled={sandboxBusy} onClick={() => toggleDemoSandbox('load')}>
              Load Demo Sample Data
            </Button>
            <Button size="sm" variant="outline" disabled={sandboxBusy} onClick={() => toggleDemoSandbox('clear')}>
              Clear Demo Data
            </Button>
            <Button size="sm" variant="emerald" onClick={handleBackup}>
              <Download className="w-3.5 h-3.5" /> Export DB Backup
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Website Lead Integration (www.myscoreindia.co.in -> crm.myscoreindia.co.in) */}
      <Card accent="teal">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle>Website Lead Integration (www.myscoreindia.co.in)</CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              Receive verified website enquiry leads via rate-limited API and import them into CRM Leads without duplicates
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <StatusText status={webStatus?.configured ? 'active' : 'pending_approval'} />
            <span className="font-mono text-slate-600">
              {webStatus?.configured ? 'API Key Configured' : 'Set WEBSITE_ENQUIRY_API_KEY env var'}
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <div>
              <p className="font-semibold text-slate-700">Enquiry Intake Endpoint</p>
              <p className="font-mono text-blue-900 mt-0.5">POST /api/integrations/website-enquiry</p>
              <p className="text-slate-500 mt-1">
                Header: <span className="font-mono">X-Website-API-Key</span> · Required JSON: fullName, mobile (10-digit), email, packageInterest, notes
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-700">Public Packages Feed &amp; CORS Allowlist</p>
              <p className="font-mono text-emerald-800 mt-0.5">GET /api/integrations/packages</p>
              <p className="text-slate-500 mt-1 truncate">
                Allowed Origins: {(webStatus?.allowedOrigins || []).join(', ') || 'myscoreindia.co.in'}
              </p>
            </div>
          </div>

          <Table>
            <thead>
              <tr>
                <Th>Web Ref</Th>
                <Th>Lead Name</Th>
                <Th>Mobile / Email</Th>
                <Th>Package Interest</Th>
                <Th>Received</Th>
                <Th>Sync Status</Th>
                <Th className="text-right">Action</Th>
              </tr>
            </thead>
            <tbody>
              {webEnquiries.map((enq) => (
                <tr key={enq.id}>
                  <Td className="font-mono text-xs font-bold text-teal-800">{enq.enquiryCode}</Td>
                  <Td className="font-medium text-slate-900">{enq.fullName}</Td>
                  <Td className="text-xs">
                    <p className="font-mono">{enq.mobile}</p>
                    <p className="text-slate-500">{enq.email || '—'}</p>
                  </Td>
                  <Td className="text-xs">{enq.packageInterest || 'General Enquiry'}</Td>
                  <Td className="font-mono text-xs">{formatDate(enq.receivedAt)}</Td>
                  <Td>
                    <StatusText status={enq.importedToCrm ? 'completed' : 'pending'} />
                  </Td>
                  <Td className="text-right">
                    {enq.importedToCrm ? (
                      <span className="text-xs font-mono text-emerald-700">Synced</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="emerald"
                        disabled={importingId === enq.id}
                        onClick={() => importWebsiteEnquiry(enq)}
                      >
                        {importingId === enq.id ? 'Importing...' : 'Import to CRM Leads'}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
              {webEnquiries.length === 0 && (
                <tr>
                  <Td colSpan={7 as any} className="text-center py-6 text-xs text-slate-500">
                    No website enquiry submissions buffered yet.
                  </Td>
                </tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card accent="blue">
          <CardHeader><CardTitle>Company Profile &amp; Contact Settings</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>Company Name</Label>
              <Input
                value={company.companyName || ''}
                onChange={(e) => setSettings({ ...settings, company_profile: { ...company, companyName: e.target.value } })}
              />
            </div>
            <div>
              <Label>Mobile</Label>
              <Input
                value={company.mobile || ''}
                onChange={(e) => setSettings({ ...settings, company_profile: { ...company, mobile: e.target.value } })}
              />
            </div>
            <div>
              <Label>Office Address</Label>
              <Input
                value={company.address || ''}
                onChange={(e) => setSettings({ ...settings, company_profile: { ...company, address: e.target.value } })}
              />
            </div>
            <Button size="sm" onClick={() => saveSection('company_profile', settings.company_profile)}>
              Save Company Profile
            </Button>
          </CardContent>
        </Card>

        <Card accent="emerald">
          <CardHeader><CardTitle>GST &amp; ID Prefix Formats</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>GSTIN</Label>
                <Input
                  value={gst.gstin || ''}
                  onChange={(e) => setSettings({ ...settings, gst_config: { ...gst, gstin: e.target.value } })}
                />
              </div>
              <div>
                <Label>Default GST Rate (%)</Label>
                <Input
                  type="number"
                  value={gst.defaultGstRate ?? 18}
                  onChange={(e) => setSettings({ ...settings, gst_config: { ...gst, defaultGstRate: Number(e.target.value) } })}
                />
              </div>
              <div>
                <Label>Customer ID Prefix</Label>
                <Input
                  value={prefixes.customerPrefix || 'MSI-CUST-'}
                  onChange={(e) => setSettings({ ...settings, prefixes: { ...prefixes, customerPrefix: e.target.value } })}
                />
              </div>
              <div>
                <Label>Partner ID Prefix</Label>
                <Input
                  value={prefixes.partnerPrefix || 'MSI-PTR-'}
                  onChange={(e) => setSettings({ ...settings, prefixes: { ...prefixes, partnerPrefix: e.target.value } })}
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="emerald" onClick={() => saveSection('gst_config', settings.gst_config)}>Save GST</Button>
              <Button size="sm" variant="outline" onClick={() => saveSection('prefixes', settings.prefixes)}>Save Prefixes</Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* User Access Control */}
      <Card accent="indigo">
        <CardHeader><CardTitle>Authorized User Accounts ({usersList.length})</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Updated</Th><Th>Status</Th><Th className="text-right">Access</Th></tr>
            </thead>
            <tbody>
              {usersList.map((u) => (
                <tr key={u.id} className="hover:bg-indigo-50/30 transition-colors">
                  <Td className="font-medium">{u.fullName || '—'}</Td>
                  <Td className="text-xs font-mono">{u.email}</Td>
                  <Td className="text-xs uppercase font-semibold text-indigo-800">{u.role} {u.designation ? `(${u.designation})` : ''}</Td>
                  <Td className="font-mono text-xs">{formatDate(tsToIso(u.updatedAt))}</Td>
                  <Td><StatusText status={u.isActive ? 'active' : 'suspended'} /></Td>
                  <Td className="text-right">
                    <Button size="sm" variant="outline" onClick={() => toggleUserActive(u)}>
                      {u.isActive ? 'Suspend' : 'Activate'}
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* Immutable Audit Logs */}
      <Card accent="rose">
        <CardHeader><CardTitle>Security &amp; Compliance Audit Logs</CardTitle></CardHeader>
        <CardContent className="p-0 max-h-96 overflow-y-auto">
          <Table>
            <thead>
              <tr><Th>Action</Th><Th>User</Th><Th>Role</Th><Th>Entity</Th><Th>Timestamp</Th></tr>
            </thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.id}>
                  <Td className="font-mono text-xs font-semibold text-blue-900">{a.action}</Td>
                  <Td className="text-xs">{a.userEmail || 'System'}</Td>
                  <Td className="text-xs uppercase">{a.userRole || '—'}</Td>
                  <Td className="font-mono text-xs">{a.entityType} {a.entityId ? `#${a.entityId}` : ''}</Td>
                  <Td className="font-mono text-xs">{formatDate(tsToIso(a.createdAt))}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
