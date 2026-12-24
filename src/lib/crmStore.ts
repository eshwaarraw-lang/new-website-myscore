import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase.ts';

export function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function cleanId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

export function emailToInviteId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 128);
}

export function tsToIso(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'seconds' in (val as any)) {
    return new Date((val as any).seconds * 1000).toISOString();
  }
  return String(val);
}

export async function secureServerPost<T = any>(url: string, body: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication required for server API operation.');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Server validation failed (${res.status})`);
  }
  return data as T;
}

export async function secureServerGet<T = any>(url: string): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication required for server API operation.');
  }
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Server request failed (${res.status})`);
  }
  return data as T;
}

export async function listCollection<T = Record<string, any>>(
  collectionName: string,
  constraints: QueryConstraint[] = []
): Promise<(T & { id: string })[]> {
  try {
    const colRef = collection(db, collectionName);
    const q = constraints.length > 0 ? query(colRef, ...constraints) : query(colRef);
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function getDocumentById<T = Record<string, any>>(
  collectionName: string,
  id: string
): Promise<(T & { id: string }) | null> {
  try {
    const dRef = doc(db, collectionName, id);
    const snap = await getDoc(dRef);
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as T) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${collectionName}/${id}`);
  }
}

export function subscribeCollection<T = Record<string, any>>(
  collectionName: string,
  constraints: QueryConstraint[],
  onData: (rows: (T & { id: string })[]) => void
): () => void {
  const colRef = collection(db, collectionName);
  const q = constraints.length > 0 ? query(colRef, ...constraints) : query(colRef);
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) })));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collectionName);
    }
  );
}

export async function createRecord(
  collectionName: string,
  id: string,
  payload: Record<string, any>
): Promise<string> {
  try {
    const dRef = doc(db, collectionName, id);
    await setDoc(dRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${collectionName}/${id}`);
  }
}

export async function updateRecord(
  collectionName: string,
  id: string,
  payload: Record<string, any>
): Promise<void> {
  try {
    const dRef = doc(db, collectionName, id);
    await updateDoc(dRef, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${collectionName}/${id}`);
  }
}

export async function appendAuditLog(params: {
  action: string;
  entityType: string;
  entityId?: string;
  userRole: string;
  summary?: string;
}) {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    const id = cleanId('AUD');
    await setDoc(doc(db, 'audit_logs', id), {
      userUid: uid,
      userEmail: clampStr(auth.currentUser?.email || '', 160),
      userRole: clampStr(params.userRole, 24),
      action: clampStr(params.action, 80),
      entityType: clampStr(params.entityType, 64),
      entityId: clampStr(params.entityId || '', 128),
      summary: clampStr(params.summary || '', 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit telemetry
  }
}

export async function createNotification(params: {
  userUid?: string;
  targetRole: 'admin' | 'employee' | 'partner' | 'customer' | 'all';
  eventType?: string;
  title: string;
  message: string;
}) {
  try {
    const id = cleanId('NTF');
    await setDoc(doc(db, 'notifications', id), {
      userUid: clampStr(params.userUid || '', 128),
      targetRole: params.targetRole,
      eventType: clampStr(params.eventType || 'System', 80),
      title: clampStr(params.title, 180),
      message: clampStr(params.message, 600),
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'notifications');
  }
}

export async function uploadFileToFirebaseStorage(params: {
  folder: 'credit_reports' | 'customer_documents';
  customerUidOrId: string;
  customerUid?: string;
  customerEmail?: string;
  partnerUid?: string;
  file: File;
}): Promise<{ storagePath: string; fileName: string }> {
  const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const uniqueName = `${Date.now()}_${safeName}`;
  const storagePath = `${params.folder}/${params.customerUidOrId}/${uniqueName}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, params.file, {
    contentType: params.file.type || 'application/pdf',
    customMetadata: {
      uploadedByUid: auth.currentUser?.uid || '',
      customerUid: params.customerUid || '',
      customerEmail: (params.customerEmail || '').trim().toLowerCase(),
      partnerUid: params.partnerUid || '',
    },
  });
  return { storagePath, fileName: safeName };
}

export async function getStorageFileDownloadUrl(storagePath: string): Promise<string> {
  const storageRef = ref(storage, storagePath);
  return getDownloadURL(storageRef);
}

export async function triggerStorageFileDownload(
  storagePath: string,
  fileName?: string
): Promise<void> {
  const url = await getStorageFileDownloadUrl(storagePath);
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (fileName) a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function ensureBaseFirestorePackagesAndSettings(): Promise<void> {
  try {
    const existingPkgs = await getDocs(
      query(collection(db, 'service_packages'), where('isActive', '==', true))
    );
    if (existingPkgs.empty) {
      const res = await fetch('/api/secure/packages-catalog');
      const catalog = (await res.json()) as any[];
      const batch = writeBatch(db);
      for (const pkg of catalog) {
        batch.set(doc(db, 'service_packages', pkg.id), {
          packageCode: clampStr(pkg.packageCode, 32),
          name: clampStr(pkg.name, 120),
          category: clampStr(pkg.category, 64),
          bureausCovered: clampStr(pkg.bureausCovered, 80),
          basePrice: Number(pkg.basePrice),
          gstPercent: Number(pkg.gstPercent),
          validityDays: Number(pkg.validityDays),
          validityLabel: clampStr(pkg.validityLabel, 64),
          defaultCommissionPercent: Number(pkg.defaultCommissionPercent || 15),
          cashbackGuarantee: Boolean(pkg.cashbackGuarantee),
          features: Array.isArray(pkg.features) ? pkg.features.slice(0, 25) : [],
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const compDoc = await getDoc(doc(db, 'system_settings', 'company_profile'));
    if (!compDoc.exists()) {
      const uid = auth.currentUser?.uid || '';
      const batch = writeBatch(db);
      batch.set(doc(db, 'system_settings', 'company_profile'), {
        sectionKey: 'company_profile',
        data: {
          companyName: 'MyscoreIndia Credit Solutions',
          tagline: 'Credit Advisory | Analysis | Education | Dispute Services',
          mobile: '8074806575',
          address: 'Flat No: 4/5, Raviteja Towers, Chinnabondilipuram, Srikakulam, Andhra Pradesh 532001',
          website: 'https://myscore.ind.in',
        },
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'system_settings', 'gst_config'), {
        sectionKey: 'gst_config',
        data: { gstin: '37MYSCORE0000A1Z5', defaultGstRate: 18, state: 'Andhra Pradesh' },
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'system_settings', 'prefixes'), {
        sectionKey: 'prefixes',
        data: {
          customerPrefix: 'MSI-CUST-',
          partnerPrefix: 'MSI-PTR-',
          leadPrefix: 'MSI-LD-',
          invoicePrefix: 'MSI-INV-',
        },
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (error) {
    // Non-fatal if caller is non-admin
    console.warn('Base package/settings seed skipped:', error);
  }
}

export async function clearDemoRecords(): Promise<number> {
  const demoCollections = [
    'customers',
    'leads',
    'subscriptions',
    'credit_reports',
    'credit_accounts',
    'report_analyses',
    'disputes',
    'bureau_dispute_updates',
    'customer_documents',
    'payments',
    'invoices',
    'partner_commissions',
    'tasks',
  ];
  let deleted = 0;
  const batch = writeBatch(db);
  for (const col of demoCollections) {
    try {
      const snap = await getDocs(query(collection(db, col), where('isDemo', '==', true)));
      snap.forEach((d) => {
        batch.delete(d.ref);
        deleted++;
      });
    } catch {
      // ignore
    }
  }
  if (deleted > 0) await batch.commit();
  return deleted;
}
