import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';
import {
  appendAuditLog,
  clampStr,
  cleanId,
  createNotification,
  emailToInviteId,
  ensureBaseFirestorePackagesAndSettings,
  secureServerPost,
} from '../lib/crmStore.ts';

export type AppRole = 'admin' | 'partner' | 'customer' | 'employee';
export type PortalTab = 'admin' | 'employee' | 'partner' | 'customer';

export const OWNER_ADMIN_EMAIL = 'eshwaarraw@gmail.com';

export interface AuthUser {
  uid: string;
  email: string;
  fullName: string;
  role: AppRole;
  designation: string | null;
  permissions: string[];
  partnerId: string | null;
  partnerCode: string | null;
  partnerStatus: string | null;
  customerId: string | null;
  customerCode: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  employeeRole: string | null;
}

export interface PartnerOnboardingPayload {
  fullName: string;
  firmName: string;
  mobile: string;
  whatsappNumber?: string;
  email: string;
  panNumber: string;
  businessAddress: string;
  state: string;
  district: string;
  bankAccountNumber?: string;
  ifscCode?: string;
  password?: string;
}

export interface CustomerOnboardingPayload {
  fullName: string;
  mobile: string;
  whatsappNumber?: string;
  email: string;
  city?: string;
  state?: string;
  occupation?: string;
  employmentType?: string;
  password: string;
  consentAccepted: boolean;
}

interface PendingGooglePartner {
  uid: string;
  email: string;
  fullName: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  needsEmailVerification: { email: string; portal: PortalTab } | null;
  pendingGooglePartner: PendingGooglePartner | null;
  toastMessage: { type: 'success' | 'error'; text: string } | null;
  notify: (text: string, type?: 'success' | 'error') => void;
  loginWithGoogle: (portal: PortalTab) => Promise<{ requiresPartnerForm?: boolean } | void>;
  loginWithEmail: (email: string, password: string, portal: PortalTab) => Promise<void>;
  registerPartner: (payload: PartnerOnboardingPayload) => Promise<void>;
  completeGooglePartnerProfile: (payload: Omit<PartnerOnboardingPayload, 'password'>) => Promise<void>;
  registerCustomer: (payload: CustomerOnboardingPayload) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  checkEmailVerification: () => Promise<boolean>;
  cancelPendingOnboarding: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function safeGetDoc(col: string, id: string) {
  try {
    return await getDoc(doc(db, col, id));
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [needsEmailVerification, setNeedsEmailVerification] = useState<{
    email: string;
    portal: PortalTab;
  } | null>(null);
  const [pendingGooglePartner, setPendingGooglePartner] = useState<PendingGooglePartner | null>(null);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Prevents onAuthStateChanged from racing with explicit portal login/register flows
  const explicitFlowRef = useRef<PortalTab | null>(null);
  const pendingCustomerMetaRef = useRef<Partial<CustomerOnboardingPayload> | null>(null);

  const notify = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ type, text });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const buildAdminUser = useCallback(
    (uid: string, email: string, fullName: string, designation = 'Managing Director'): AuthUser => ({
      uid,
      email,
      fullName,
      role: 'admin',
      designation,
      permissions: ['*'],
      partnerId: null,
      partnerCode: null,
      partnerStatus: null,
      customerId: null,
      customerCode: null,
      employeeId: null,
      employeeCode: null,
      employeeRole: null,
    }),
    []
  );

  const resolveFirebaseSession = useCallback(
    async (
      fbUser: FirebaseUser,
      expectedPortal: PortalTab | null
    ): Promise<{ resolvedUser: AuthUser | null; requiresPartnerForm?: boolean }> => {
      const uid = fbUser.uid;
      const email = (fbUser.email || '').trim().toLowerCase();
      const displayName = fbUser.displayName || email.split('@')[0] || 'MyscoreIndia User';

      // 1. Check Owner Admin / Admins collection
      const adminSnap = await safeGetDoc('admins', uid);
      const isOwnerEmail = email === OWNER_ADMIN_EMAIL;

      if (isOwnerEmail || (adminSnap && adminSnap.exists())) {
        if (expectedPortal && expectedPortal !== 'admin') {
          await signOut(auth);
          throw new Error(
            'This account is registered as an Administrator. Please sign in through the Admin Portal.'
          );
        }

        if (isOwnerEmail && (!adminSnap || !adminSnap.exists())) {
          try {
            const batch = writeBatch(db);
            batch.set(doc(db, 'admins', uid), {
              uid,
              adminCode: 'MSI-ADM-001',
              email,
              fullName: clampStr(displayName, 120),
              designation: 'Chief Administrator',
              isActive: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users', uid), {
              uid,
              email,
              fullName: clampStr(displayName, 120),
              role: 'admin',
              designation: 'Chief Administrator',
              isActive: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
          }
        }

        const adminData = adminSnap?.exists() ? adminSnap.data() : null;
        if (adminData && adminData.isActive === false) {
          await signOut(auth);
          throw new Error('This Administrator account is inactive.');
        }

        await ensureBaseFirestorePackagesAndSettings();
        return {
          resolvedUser: buildAdminUser(
            uid,
            email,
            adminData?.fullName || displayName,
            adminData?.designation || 'Chief Administrator'
          ),
        };
      }

      // 2. Check active Employee or claimable Admin-issued Employee Invite
      const empSnap = await safeGetDoc('employees', uid);
      if (empSnap && empSnap.exists()) {
        if (expectedPortal && expectedPortal !== 'employee') {
          await signOut(auth);
          throw new Error(
            'This account belongs to an internal Staff / Employee account. Please select the Employee tab to sign in.'
          );
        }
        const emp = empSnap.data();
        if (emp.status !== 'active') {
          await signOut(auth);
          throw new Error('Your staff account has been suspended. Contact your Administrator.');
        }
        return {
          resolvedUser: {
            uid,
            email,
            fullName: emp.fullName || displayName,
            role: 'employee',
            designation: emp.designation || 'Staff Executive',
            permissions: ['staff'],
            partnerId: null,
            partnerCode: null,
            partnerStatus: null,
            customerId: null,
            customerCode: null,
            employeeId: empSnap.id,
            employeeCode: emp.employeeCode || null,
            employeeRole: emp.designation || 'Staff Executive',
          },
        };
      }

      if (email) {
        const inviteId = emailToInviteId(email);
        const inviteSnap = await safeGetDoc('employee_invites', inviteId);
        if (inviteSnap && inviteSnap.exists()) {
          const inv = inviteSnap.data();
          if (inv.status === 'active') {
            if (expectedPortal && expectedPortal !== 'employee') {
              await signOut(auth);
              throw new Error(
                'You have an internal Employee invitation. Please select the Employee tab to sign in.'
              );
            }
            const batch = writeBatch(db);
            batch.set(doc(db, 'employees', uid), {
              uid,
              employeeCode: clampStr(inv.employeeCode, 32),
              fullName: clampStr(inv.fullName || displayName, 120),
              email,
              mobile: clampStr(inv.mobile || '0000000000', 20),
              designation: inv.designation,
              department: clampStr(inv.department || 'Credit Advisory', 80),
              status: 'active',
              createdByUid: clampStr(inv.createdByUid, 128),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users', uid), {
              uid,
              email,
              fullName: clampStr(inv.fullName || displayName, 120),
              role: 'employee',
              designation: clampStr(inv.designation, 80),
              isActive: true,
              employeeId: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.update(doc(db, 'employee_invites', inviteId), {
              status: 'claimed',
              claimedByUid: uid,
              updatedAt: serverTimestamp(),
            });
            await batch.commit();

            return {
              resolvedUser: {
                uid,
                email,
                fullName: inv.fullName || displayName,
                role: 'employee',
                designation: inv.designation,
                permissions: ['staff'],
                partnerId: null,
                partnerCode: null,
                partnerStatus: null,
                customerId: null,
                customerCode: null,
                employeeId: uid,
                employeeCode: inv.employeeCode,
                employeeRole: inv.designation,
              },
            };
          }
        }
      }

      // If Admin or Employee portal was explicitly selected and neither matched:
      if (expectedPortal === 'admin') {
        await signOut(auth);
        throw new Error(
          `Access denied for ${email}. Only authorized Administrators can access the Admin Portal.`
        );
      }
      if (expectedPortal === 'employee') {
        await signOut(auth);
        throw new Error(
          `Access denied for ${email}. Only Admin-invited Employees can access the Employee Portal.`
        );
      }

      // 3. Check Channel Partner collection
      const partnerSnap = await getDocs(
        query(collection(db, 'partners'), where('ownerUid', '==', uid))
      );
      if (!partnerSnap.empty) {
        if (expectedPortal && expectedPortal !== 'partner') {
          await signOut(auth);
          throw new Error(
            'This account is registered as a Channel Partner. Please use the Partner Portal.'
          );
        }
        const pDoc = partnerSnap.docs[0];
        const p = pDoc.data();
        if (p.partnerStatus === 'suspended') {
          await signOut(auth);
          throw new Error('Your Channel Partner account is suspended. Please contact Admin.');
        }
        return {
          resolvedUser: {
            uid,
            email,
            fullName: p.fullName || displayName,
            role: 'partner',
            designation: p.firmName || 'Channel Partner',
            permissions: ['partner'],
            partnerId: pDoc.id,
            partnerCode: p.partnerCode || null,
            partnerStatus: p.partnerStatus || 'pending_approval',
            customerId: null,
            customerCode: null,
            employeeId: null,
            employeeCode: null,
            employeeRole: null,
          },
        };
      }

      if (expectedPortal === 'partner') {
        setPendingGooglePartner({ uid, email, fullName: displayName });
        return { resolvedUser: null, requiresPartnerForm: true };
      }

      // 4. Check Customer collection (owned OR unclaimed pre-created profile matching verified email)
      const custSnap = await getDocs(
        query(collection(db, 'customers'), where('ownerUid', '==', uid))
      );
      if (!custSnap.empty) {
        const cDoc = custSnap.docs[0];
        const c = cDoc.data();
        return {
          resolvedUser: {
            uid,
            email,
            fullName: c.fullName || displayName,
            role: 'customer',
            designation: 'Client Account',
            permissions: ['customer'],
            partnerId: c.partnerId || null,
            partnerCode: null,
            partnerStatus: null,
            customerId: cDoc.id,
            customerCode: c.customerCode || null,
            employeeId: null,
            employeeCode: null,
            employeeRole: null,
          },
        };
      }

      if (email) {
        try {
          const unclaimedSnap = await getDocs(
            query(
              collection(db, 'customers'),
              where('email', '==', email),
              where('ownerUid', '==', '')
            )
          );
          if (!unclaimedSnap.empty) {
            const cDoc = unclaimedSnap.docs[0];
            const c = cDoc.data();
            await updateDoc(doc(db, 'customers', cDoc.id), {
              ownerUid: uid,
              updatedAt: serverTimestamp(),
            });
            await setDoc(doc(db, 'users', uid), {
              uid,
              email,
              fullName: clampStr(c.fullName || displayName, 120),
              role: 'customer',
              designation: 'Client',
              isActive: true,
              customerId: cDoc.id,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            pendingCustomerMetaRef.current = null;
            return {
              resolvedUser: {
                uid,
                email,
                fullName: c.fullName || displayName,
                role: 'customer',
                designation: 'Client Account',
                permissions: ['customer'],
                partnerId: c.partnerId || null,
                partnerCode: null,
                partnerStatus: null,
                customerId: cDoc.id,
                customerCode: c.customerCode || null,
                employeeId: null,
                employeeCode: null,
                employeeRole: null,
              },
            };
          }
        } catch (claimErr) {
          console.warn('Customer pre-created profile lookup skipped:', claimErr);
        }
      }

      // 5. Auto-provision new Customer profile on verified Customer Sign-In
      if (expectedPortal === 'customer') {
        const regMeta = pendingCustomerMetaRef.current;
        const resolvedName = clampStr(regMeta?.fullName || displayName, 120);
        const customerCode = `MSI-CUST-${Math.floor(10000 + Math.random() * 89999)}`;
        const today = new Date().toISOString().slice(0, 10);
        const batch = writeBatch(db);
        batch.set(doc(db, 'customers', uid), {
          customerCode,
          ownerUid: uid,
          partnerId: '',
          partnerUid: '',
          assignedEmployeeUid: '',
          fullName: resolvedName,
          mobile: clampStr(regMeta?.mobile || 'PendingMobile', 20),
          whatsappNumber: clampStr(regMeta?.whatsappNumber || regMeta?.mobile || '', 20),
          email,
          dob: '',
          panMasked: '',
          address: '',
          state: clampStr(regMeta?.state || '', 80),
          district: '',
          city: clampStr(regMeta?.city || '', 80),
          pinCode: '',
          occupation: clampStr(regMeta?.occupation || '', 80),
          employmentType: clampStr(regMeta?.employmentType || 'Salaried', 40),
          customerSource: regMeta ? 'Self Portal (Email)' : 'Self Portal (Google)',
          registrationDate: today,
          status: 'active',
          notes: regMeta
            ? 'Registered via Customer Portal Email Verification.'
            : 'Registered via Customer Portal Google Sign-In.',
          consentAccepted: true,
          isDemo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'users', uid), {
          uid,
          email,
          fullName: resolvedName,
          role: 'customer',
          designation: 'Client',
          isActive: true,
          customerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        pendingCustomerMetaRef.current = null;

        await createNotification({
          targetRole: 'admin',
          eventType: 'Customer Registration',
          title: `New Customer Registered (${customerCode})`,
          message: `${resolvedName} (${email}) joined via Customer Portal.`,
        }).catch(() => {});

        return {
          resolvedUser: {
            uid,
            email,
            fullName: resolvedName,
            role: 'customer',
            designation: 'Client Account',
            permissions: ['customer'],
            partnerId: null,
            partnerCode: null,
            partnerStatus: null,
            customerId: uid,
            customerCode,
            employeeId: null,
            employeeCode: null,
            employeeRole: null,
          },
        };
      }

      return { resolvedUser: null };
    },
    [buildAdminUser]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (explicitFlowRef.current) {
        return;
      }
      if (!fbUser) {
        setUser(null);
        setNeedsEmailVerification(null);
        setAuthLoading(false);
        return;
      }
      if (!fbUser.emailVerified) {
        setNeedsEmailVerification({ email: fbUser.email || '', portal: 'customer' });
        setUser(null);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      try {
        const { resolvedUser } = await resolveFirebaseSession(fbUser, null);
        setUser(resolvedUser);
        setNeedsEmailVerification(null);
      } catch (err) {
        console.error('Auth state resolution error:', err);
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [resolveFirebaseSession]);

  const loginWithGoogle = useCallback(
    async (portal: PortalTab) => {
      explicitFlowRef.current = portal;
      setPendingGooglePartner(null);
      setNeedsEmailVerification(null);
      try {
        const cred = await signInWithPopup(auth, googleAuthProvider);
        const { resolvedUser, requiresPartnerForm } = await resolveFirebaseSession(cred.user, portal);
        if (requiresPartnerForm) {
          return { requiresPartnerForm: true };
        }
        setUser(resolvedUser);
        if (resolvedUser) {
          await appendAuditLog({
            action: 'LOGIN_GOOGLE',
            entityType: 'auth',
            entityId: resolvedUser.uid,
            userRole: resolvedUser.role,
            summary: `Signed in via Google (${portal} portal)`,
          });
        }
      } finally {
        explicitFlowRef.current = null;
      }
    },
    [resolveFirebaseSession]
  );

  const loginWithEmail = useCallback(
    async (emailInput: string, password: string, portal: PortalTab) => {
      explicitFlowRef.current = portal;
      setPendingGooglePartner(null);
      try {
        const cred = await signInWithEmailAndPassword(auth, emailInput.trim(), password);
        if (!cred.user.emailVerified) {
          await sendEmailVerification(cred.user).catch(() => {});
          setNeedsEmailVerification({ email: cred.user.email || emailInput, portal });
          setUser(null);
          throw new Error(
            'Your email address is not yet verified. A verification link has been sent to your inbox.'
          );
        }
        const { resolvedUser, requiresPartnerForm } = await resolveFirebaseSession(cred.user, portal);
        if (requiresPartnerForm) {
          throw new Error('Partner profile not submitted yet. Complete Partner Registration first.');
        }
        setUser(resolvedUser);
        if (resolvedUser) {
          await appendAuditLog({
            action: 'LOGIN_EMAIL',
            entityType: 'auth',
            entityId: resolvedUser.uid,
            userRole: resolvedUser.role,
            summary: `Signed in via Email/Password (${portal} portal)`,
          });
        }
      } catch (err: any) {
        if (err?.code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password sign-in is not yet enabled in Firebase Console. Please use Google Sign-In or enable Email/Password under Firebase Console → Authentication → Sign-in method.'
          );
        }
        if (err?.code === 'auth/invalid-credential' || err?.code === 'auth/wrong-password' || err?.code === 'auth/user-not-found') {
          throw new Error('Invalid email address or password.');
        }
        throw err;
      } finally {
        explicitFlowRef.current = null;
      }
    },
    [resolveFirebaseSession]
  );

  const writePartnerDocuments = useCallback(
    async (uid: string, payload: Omit<PartnerOnboardingPayload, 'password'>) => {
      const kyc = await secureServerPost<{
        panMasked: string;
        bankAccountMasked: string;
        ifscCode: string;
        mobile: string;
      }>('/api/secure/validate-kyc', {
        panNumber: payload.panNumber,
        bankAccountNumber: payload.bankAccountNumber || '',
        ifscCode: payload.ifscCode || '',
        mobile: payload.mobile,
      });

      const partnerCode = `MSI-PTR-${Math.floor(1000 + Math.random() * 8999)}`;
      const cleanEmail = payload.email.trim().toLowerCase();
      const batch = writeBatch(db);
      batch.set(doc(db, 'partners', uid), {
        partnerCode,
        ownerUid: uid,
        fullName: clampStr(payload.fullName, 120),
        firmName: clampStr(payload.firmName, 160),
        mobile: clampStr(kyc.mobile || payload.mobile, 20),
        whatsappNumber: clampStr(payload.whatsappNumber || kyc.mobile || payload.mobile, 20),
        email: clampStr(cleanEmail, 160),
        panMasked: clampStr(kyc.panMasked, 20),
        businessAddress: clampStr(payload.businessAddress, 300),
        state: clampStr(payload.state, 80),
        district: clampStr(payload.district, 80),
        bankAccountMasked: clampStr(kyc.bankAccountMasked, 32),
        ifscCode: clampStr(kyc.ifscCode, 16),
        kycStatus: 'pending',
        partnerStatus: 'pending_approval',
        commissionType: 'percentage',
        commissionRate: 15,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', uid), {
        uid,
        email: clampStr(cleanEmail, 160),
        fullName: clampStr(payload.fullName, 120),
        role: 'partner',
        designation: clampStr(payload.firmName, 80),
        isActive: true,
        partnerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await createNotification({
        targetRole: 'admin',
        eventType: 'Partner Application',
        title: `New Partner Application (${partnerCode})`,
        message: `${payload.firmName} (${payload.fullName}) submitted KYC for Admin approval.`,
      }).catch(() => {});

      return partnerCode;
    },
    []
  );

  const completeGooglePartnerProfile = useCallback(
    async (payload: Omit<PartnerOnboardingPayload, 'password'>) => {
      const current = auth.currentUser;
      if (!current) {
        throw new Error('Google session expired. Please sign in again.');
      }
      explicitFlowRef.current = 'partner';
      try {
        await writePartnerDocuments(current.uid, payload);
        setPendingGooglePartner(null);
        const { resolvedUser } = await resolveFirebaseSession(current, 'partner');
        setUser(resolvedUser);
      } finally {
        explicitFlowRef.current = null;
      }
    },
    [resolveFirebaseSession, writePartnerDocuments]
  );

  const registerPartner = useCallback(
    async (payload: PartnerOnboardingPayload) => {
      if (!payload.password || payload.password.length < 8) {
        throw new Error('Password must be at least 8 characters.');
      }
      explicitFlowRef.current = 'partner';
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          payload.email.trim(),
          payload.password
        );
        await updateProfile(cred.user, { displayName: payload.fullName.trim() }).catch(() => {});
        await sendEmailVerification(cred.user).catch(() => {});
        setNeedsEmailVerification({ email: payload.email.trim(), portal: 'partner' });
        setUser(null);
        notify(
          'Verification email sent. Please verify your email inbox first, then click "I Verified My Email" to submit your Partner KYC.'
        );
      } catch (err: any) {
        if (err?.code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password registration requires enabling Email/Password in Firebase Console, OR simply click "Sign in with Google" on the Partner Portal to submit your KYC immediately.'
          );
        }
        throw err;
      } finally {
        explicitFlowRef.current = null;
      }
    },
    [notify]
  );

  const registerCustomer = useCallback(
    async (payload: CustomerOnboardingPayload) => {
      if (!payload.consentAccepted) {
        throw new Error('Please accept the advisory consent authorization to register.');
      }
      if (!payload.password || payload.password.length < 8) {
        throw new Error('Password must be at least 8 characters.');
      }
      explicitFlowRef.current = 'customer';
      pendingCustomerMetaRef.current = {
        fullName: payload.fullName,
        mobile: payload.mobile,
        whatsappNumber: payload.whatsappNumber,
        city: payload.city,
        state: payload.state,
        occupation: payload.occupation,
        employmentType: payload.employmentType,
      };
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          payload.email.trim(),
          payload.password
        );
        await updateProfile(cred.user, { displayName: payload.fullName.trim() }).catch(() => {});
        await sendEmailVerification(cred.user).catch(() => {});
        setNeedsEmailVerification({ email: payload.email.trim(), portal: 'customer' });
        setUser(null);
        notify(
          'Verification link sent to your email. Please confirm your email address, then click "I Verified My Email" to open your Customer Dashboard.'
        );
      } catch (err: any) {
        if (err?.code === 'auth/operation-not-allowed') {
          throw new Error(
            'Email/Password sign-up requires enabling Email/Password in Firebase Console. Click "Sign in with Google" to open your Customer Portal immediately.'
          );
        }
        throw err;
      } finally {
        explicitFlowRef.current = null;
      }
    },
    [notify]
  );

  const sendResetEmail = useCallback(async (emailInput: string) => {
    if (!emailInput.trim()) throw new Error('Enter your registered email address.');
    await sendPasswordResetEmail(auth, emailInput.trim());
  }, []);

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) throw new Error('No pending account session found.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const checkEmailVerification = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) return false;
    await reload(current);
    if (!current.emailVerified) return false;
    const portal = needsEmailVerification?.portal || 'customer';
    setNeedsEmailVerification(null);
    const { resolvedUser, requiresPartnerForm } = await resolveFirebaseSession(current, portal);
    if (requiresPartnerForm) {
      return true;
    }
    setUser(resolvedUser);
    return true;
  }, [needsEmailVerification, resolveFirebaseSession]);

  const cancelPendingOnboarding = useCallback(async () => {
    setPendingGooglePartner(null);
    setNeedsEmailVerification(null);
    await signOut(auth).catch(() => {});
  }, []);

  const refreshProfile = useCallback(async () => {
    const current = auth.currentUser;
    if (!current || !current.emailVerified) return;
    const { resolvedUser } = await resolveFirebaseSession(current, null);
    if (resolvedUser) setUser(resolvedUser);
  }, [resolveFirebaseSession]);

  const logout = useCallback(async () => {
    setPendingGooglePartner(null);
    setNeedsEmailVerification(null);
    await signOut(auth).catch(() => {});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        needsEmailVerification,
        pendingGooglePartner,
        toastMessage,
        notify,
        loginWithGoogle,
        loginWithEmail,
        registerPartner,
        completeGooglePartnerProfile,
        registerCustomer,
        sendResetEmail,
        resendVerification,
        checkEmailVerification,
        cancelPendingOnboarding,
        refreshProfile,
        logout,
      }}
    >
      {children}
      {toastMessage && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${
            toastMessage.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-blue-200 bg-white text-slate-900'
          }`}
        >
          {toastMessage.text}
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
