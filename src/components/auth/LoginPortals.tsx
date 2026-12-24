import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Handshake,
  UserCheck,
  Lock,
  MailCheck,
  KeyRound,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Phone,
  Layers,
  ShieldAlert,
  TrendingUp,
  MapPin,
  Globe,
  Clock,
} from 'lucide-react';
import { PortalTab, useAuth } from '../../context/AuthContext.tsx';
import { BRAND } from '../../lib/utils.ts';
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
} from '../ui/primitives.tsx';

type AuthMode = 'login' | 'register' | 'reset';

const FAMILY_PHOTO_URL = '/src/assets/images/happy_indian_family_1797430426287.jpg';

type PortalRouteState = {
  portal: PortalTab;
  isStandalone: boolean;
};

function getRouteState(): PortalRouteState {
  if (typeof window === 'undefined') return { portal: 'customer', isStandalone: false };
  const params = new URLSearchParams(window.location.search);
  const queryPortal = (params.get('portal') || '').toLowerCase();
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.replace('#', '').toLowerCase();

  if (queryPortal === 'admin' || path.includes('admin') || hash === 'admin') {
    return { portal: 'admin', isStandalone: true };
  }
  if (queryPortal === 'partner' || path.includes('partner') || hash === 'partner') {
    return { portal: 'partner', isStandalone: true };
  }
  if (queryPortal === 'employee' || path.includes('employee') || hash === 'employee') {
    return { portal: 'employee', isStandalone: true };
  }
  if (queryPortal === 'customer' || path.includes('customer') || hash === 'customer') {
    return { portal: 'customer', isStandalone: true };
  }
  return { portal: 'customer', isStandalone: false };
}

export function LoginPortals() {
  const {
    loginWithGoogle,
    loginWithEmail,
    registerPartner,
    completeGooglePartnerProfile,
    registerCustomer,
    sendResetEmail,
    needsEmailVerification,
    pendingGooglePartner,
    resendVerification,
    checkEmailVerification,
    cancelPendingOnboarding,
    notify,
  } = useAuth();

  const initialRoute = getRouteState();
  const [portal, setPortal] = useState<PortalTab>(initialRoute.portal);
  const [isStandalone, setIsStandalone] = useState<boolean>(initialRoute.isStandalone);
  const [mode, setMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [familyPhotoError, setFamilyPhotoError] = useState(false);

  // Shared credentials
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');

  // Partner KYC fields
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [firmName, setFirmName] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [stateName, setStateName] = useState('Andhra Pradesh');
  const [district, setDistrict] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  // Customer fields
  const [city, setCity] = useState('');
  const [occupation, setOccupation] = useState('');
  const [employmentType, setEmploymentType] = useState('Salaried');
  const [consentAccepted, setConsentAccepted] = useState(true);

  useEffect(() => {
    if (pendingGooglePartner) {
      setPortal('partner');
      setIsStandalone(true);
      setMode('register');
      setEmail(pendingGooglePartner.email);
      setFullName(pendingGooglePartner.fullName);
      setInfoMsg(
        'Google account authenticated. Complete your Partner KYC details below to submit for Admin approval.'
      );
    }
  }, [pendingGooglePartner]);

  useEffect(() => {
    const syncFromUrl = () => {
      const next = getRouteState();
      setPortal(next.portal);
      setIsStandalone(next.isStandalone);
      setMode('login');
      setErrorMsg('');
      setInfoMsg('');
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!isStandalone) {
      document.title = `${BRAND.name} — CRM Portals`;
      return;
    }
    const labelMap: Record<PortalTab, string> = {
      customer: 'Customer Login',
      partner: 'Partner Login',
      admin: 'Admin Login',
      employee: 'Employee Login',
    };
    document.title = `${labelMap[portal]} | ${BRAND.name}`;
  }, [portal, isStandalone]);

  const switchPortal = (next: PortalTab) => {
    setPortal(next);
    setIsStandalone(true);
    setMode('login');
    setErrorMsg('');
    setInfoMsg('');
    if (typeof window !== 'undefined') {
      const targetPath = `/${next}-login`;
      window.history.pushState(null, '', targetPath);
    }
  };

  const goToPortalHub = () => {
    setIsStandalone(false);
    setMode('login');
    setErrorMsg('');
    setInfoMsg('');
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/');
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      const res = await loginWithGoogle(portal);
      if (res?.requiresPartnerForm) {
        notify('Complete your Partner KYC form to submit your Partner application.');
      } else {
        notify(`Signed in to ${portal.toUpperCase()} Portal`);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Google Sign-In failed');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      await loginWithEmail(email, password, portal);
      notify(`Signed in to ${portal.toUpperCase()} Portal`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handlePartnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      if (pendingGooglePartner) {
        await completeGooglePartnerProfile({
          fullName,
          firmName,
          mobile,
          whatsappNumber,
          email: pendingGooglePartner.email,
          panNumber,
          businessAddress,
          state: stateName,
          district,
          bankAccountNumber,
          ifscCode,
        });
        notify('Partner application submitted. Entering Partner Portal.');
      } else {
        await registerPartner({
          fullName,
          firmName,
          mobile,
          whatsappNumber,
          email,
          panNumber,
          businessAddress,
          state: stateName,
          district,
          bankAccountNumber,
          ifscCode,
          password,
        });
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Partner registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      await registerCustomer({
        fullName,
        mobile,
        whatsappNumber,
        email,
        city,
        state: stateName,
        occupation,
        employmentType,
        password,
        consentAccepted,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Customer registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      await sendResetEmail(email);
      setInfoMsg(`Password reset email sent to ${email}. Check your inbox.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not send reset email.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerification = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const ok = await checkEmailVerification();
      if (!ok) {
        setErrorMsg('Email is still unverified. Click the verification link in your inbox first.');
      } else {
        notify('Email verified! Opening your portal.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Verification check failed');
    } finally {
      setLoading(false);
    }
  };

  const portalInfo: Record<
    PortalTab,
    {
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      note: string;
      tabActive: string;
      primaryBtn: string;
      headerTint: string;
      cardAccent: 'blue' | 'emerald' | 'indigo';
    }
  > = {
    admin: {
      title: 'Admin & Operations Portal',
      subtitle: 'Executive CRM, Analyst Desk, Dispute Resolution, GST Accounts & Governance',
      icon: <ShieldCheck className="w-5 h-5 text-blue-700" />,
      note: 'Authorized Administrators & Admin-invited Staff only.',
      tabActive: 'bg-gradient-to-r from-[#0F2557] to-[#2563EB] text-white shadow-sm',
      primaryBtn:
        'bg-gradient-to-r from-[#0F2557] via-[#1E3A8A] to-[#2563EB] hover:from-[#16347A] hover:to-[#1D4ED8] text-white',
      headerTint: 'from-blue-50/80 via-indigo-50/40 to-white',
      cardAccent: 'blue',
    },
    partner: {
      title: 'Channel Partner Portal',
      subtitle: 'DSA / Franchise Client Onboarding, Progress Tracking & Commissions',
      icon: <Handshake className="w-5 h-5 text-emerald-700" />,
      note: 'New Partners can sign in with Google to submit KYC for Admin approval.',
      tabActive: 'bg-gradient-to-r from-teal-800 to-emerald-600 text-white shadow-sm',
      primaryBtn:
        'bg-gradient-to-r from-teal-700 via-emerald-700 to-emerald-600 hover:from-teal-800 hover:to-emerald-700 text-white',
      headerTint: 'from-emerald-50/80 via-teal-50/40 to-white',
      cardAccent: 'emerald',
    },
    customer: {
      title: 'Customer Login — Client Advisory Portal',
      subtitle: 'Personal Credit Reports, Manual Analysis, Dispute Progress & GST Invoices',
      icon: <UserCheck className="w-5 h-5 text-indigo-700" />,
      note: 'Clients enjoy strict single-account privacy & document isolation.',
      tabActive: 'bg-gradient-to-r from-indigo-800 to-violet-600 text-white shadow-sm',
      primaryBtn:
        'bg-gradient-to-r from-indigo-700 via-indigo-600 to-violet-600 hover:from-indigo-800 hover:to-violet-700 text-white',
      headerTint: 'from-indigo-50/85 via-violet-50/45 to-white',
      cardAccent: 'indigo',
    },
    employee: {
      title: 'Employee & Staff Portal',
      subtitle: 'Internal Credit Analysts, Case Executives & Operations Staff',
      icon: <ShieldCheck className="w-5 h-5 text-blue-700" />,
      note: 'Admin-invited Employees only.',
      tabActive: 'bg-gradient-to-r from-[#0F2557] to-[#2563EB] text-white shadow-sm',
      primaryBtn:
        'bg-gradient-to-r from-[#0F2557] via-[#1E3A8A] to-[#2563EB] hover:from-[#16347A] hover:to-[#1D4ED8] text-white',
      headerTint: 'from-blue-50/80 via-indigo-50/40 to-white',
      cardAccent: 'blue',
    },
  };

  const activePortal = portalInfo[portal];

  return (
    <div className="min-h-screen ambient-mesh flex flex-col">
      {/* Multi-Color Brand Spectrum Ribbon */}
      <div className="h-1.5 w-full spectrum-bar" />

      {/* Header */}
      <header className="bg-white/95 backdrop-blur-sm border-b border-slate-200/80 px-6 py-3.5 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 shrink-0">
            <img
              src={BRAND.logoUrl}
              alt={BRAND.name}
              referrerPolicy="no-referrer"
              className="h-10 w-auto object-contain"
            />
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="hidden lg:inline font-medium text-slate-700">{BRAND.tagline}</span>
            <span aria-hidden="true" className="hidden lg:inline text-slate-300">
              ·
            </span>
            <a
              href={`tel:${BRAND.mobile}`}
              className="hidden sm:inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <Phone className="w-3.5 h-3.5" />
              Helpline: {BRAND.mobile}
            </a>
            <a
              href="https://www.myscoreindia.co.in"
              className="inline-flex items-center gap-1.5 font-semibold text-blue-800 hover:text-blue-950 border border-blue-200 bg-blue-50/70 hover:bg-blue-100/70 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Main Website</span>
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-7 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left: Brand Executive Banner + Happy Indian Family Photo & Contact Details */}
        <div className="lg:col-span-6 flex flex-col gap-6">
          <div className="rounded-xl overflow-hidden shadow-[0_12px_30px_-10px_rgba(15,37,87,0.28)] border border-blue-900/20 bg-gradient-to-br from-[#0A1B42] via-[#133275] to-[#1E40AF] text-white">
            <div className="h-1.5 w-full spectrum-bar" />
            <div className="p-6 sm:p-7">
              <p className="text-xs font-semibold text-amber-300 tracking-wide mb-1.5">
                {BRAND.secondaryTagline}
              </p>
              <h1 className="font-display text-2xl sm:text-[26px] leading-snug font-bold text-white tracking-tight text-balance">
                Enterprise Credit Advisory &amp; Dispute Management CRM
              </h1>
              <p className="text-sm text-blue-100/90 mt-2.5 leading-relaxed">
                Centralized manual credit report ingestion, tradeline discrepancy auditing, bureau
                &amp; lender dispute drafting, GST tax invoicing, and PAN-India channel partner
                operations.
              </p>

              <div className="mt-5 pt-4 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-blue-50 items-stretch">
                <div className="flex items-start gap-2.5 bg-white/10 rounded-lg p-3 border border-white/10 h-full">
                  <TrendingUp className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <span>
                    Manual audits for TransUnion CIBIL, Experian, Equifax &amp; CRIF High Mark
                  </span>
                </div>
                <div className="flex items-start gap-2.5 bg-white/10 rounded-lg p-3 border border-white/10 h-full">
                  <Layers className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <span>Three isolated portals: Admin/Staff, Channel Partners &amp; Clients</span>
                </div>
                <div className="flex items-start gap-2.5 bg-white/10 rounded-lg p-3 border border-white/10 h-full">
                  <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>Encrypted Firebase Storage vault with masked PAN &amp; loan numbers</span>
                </div>
                <div className="flex items-start gap-2.5 bg-white/10 rounded-lg p-3 border border-white/10 h-full">
                  <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <span>Zero direct bureau API connections — 100% transparent advisory</span>
                </div>
              </div>
            </div>
          </div>

          <Card accent="spectrum" className="overflow-hidden shadow-md flex-1 flex flex-col">
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-gradient-to-br from-blue-950 via-indigo-900 to-slate-800">
              {!familyPhotoError ? (
                <img
                  src={FAMILY_PHOTO_URL}
                  alt="Happy Indian family smiling together at home with financial peace of mind"
                  referrerPolicy="no-referrer"
                  onError={() => setFamilyPhotoError(true)}
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center px-6 text-center text-blue-100 text-sm font-medium">
                  Trusted Credit Advisory for Families Across India
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0A1B42]/85 via-[#0A1B42]/35 to-transparent pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 px-5 pb-3.5 pt-6 flex items-end justify-between gap-3">
                <p className="text-sm font-semibold text-white drop-shadow-sm">
                  Trusted Credit Advisory for Indian Families &amp; Businesses
                </p>
              </div>
            </div>

            <CardContent className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Contact {BRAND.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dedicated Credit Advisory &amp; Client Support Desk
                  </p>
                </div>
                <span className="text-xs font-semibold text-blue-800">www.myscore.ind.in</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                <a
                  href={`tel:${BRAND.mobile}`}
                  className="flex items-start gap-3 rounded-lg border border-emerald-200/80 bg-emerald-50/45 hover:bg-emerald-50 transition-colors p-3 h-full"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wide">
                      Helpline &amp; WhatsApp
                    </p>
                    <p className="text-sm font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                      +91 {BRAND.mobile}
                    </p>
                  </div>
                </a>

                <a
                  href={BRAND.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-3 rounded-lg border border-blue-200/80 bg-blue-50/45 hover:bg-blue-50 transition-colors p-3 h-full"
                >
                  <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-blue-800 uppercase tracking-wide">
                      Official Website
                    </p>
                    <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
                      www.myscore.ind.in
                    </p>
                  </div>
                </a>

                <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2">
                  <div className="w-8 h-8 rounded-lg bg-[#0F2557] text-white flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-slate-700 uppercase tracking-wide">
                        Registered Head Office
                      </p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                        <Clock className="w-3 h-3 text-amber-600" />
                        Mon–Sat · 9:30 AM – 6:30 PM
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-800 mt-1 leading-relaxed">
                      {BRAND.address}
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Standalone Individual Login Page OR Root Portal Hub */}
        <div className="lg:col-span-6 flex flex-col">
          {!isStandalone && !needsEmailVerification && !pendingGooglePartner ? (
            <Card accent="spectrum" className="overflow-hidden shadow-md flex-1 flex flex-col">
              <div className="px-6 sm:px-7 pt-6 pb-5 bg-gradient-to-r from-indigo-50/80 via-blue-50/50 to-emerald-50/60 border-b border-slate-100">
                <h2 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                  Select Your Login Portal
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Dedicated, isolated login pages for Customers and Channel Partners.
                </p>
              </div>
              <CardContent className="p-6 sm:p-7 flex-1 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => switchPortal('customer')}
                    className="w-full text-left rounded-xl border-2 border-indigo-200 bg-gradient-to-r from-indigo-50/70 to-violet-50/50 hover:border-indigo-500 hover:shadow-md transition-all p-5 flex items-center justify-between gap-4 cursor-pointer group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-700 to-violet-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <UserCheck className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-indigo-950">Customer Login</h3>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          Access your 4-bureau credit reports, analysis PDFs, daily dispute status, and invoices.
                        </p>
                        <p className="text-[11px] font-mono font-semibold text-indigo-700 mt-2">
                          /customer-login
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-indigo-700 shrink-0 group-hover:translate-x-1 transition-transform" />
                  </button>

                  <button
                    type="button"
                    onClick={() => switchPortal('partner')}
                    className="w-full text-left rounded-xl border-2 border-emerald-200 bg-gradient-to-r from-emerald-50/70 to-teal-50/50 hover:border-emerald-500 hover:shadow-md transition-all p-5 flex items-center justify-between gap-4 cursor-pointer group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-teal-700 to-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <Handshake className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-emerald-950">Partner Login</h3>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          Manage referred customers, track 4-bureau dispute updates, and view commissions.
                        </p>
                        <p className="text-[11px] font-mono font-semibold text-emerald-700 mt-2">
                          /partner-login
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-emerald-700 shrink-0 group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>

                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-500">
                    Each portal uses strict Firebase role-based isolation.
                  </div>
                  <button
                    type="button"
                    onClick={() => switchPortal('admin')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-800 hover:text-blue-950 hover:underline cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Admin / Staff Login</span>
                  </button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card accent={activePortal.cardAccent} className="overflow-hidden shadow-md flex-1 flex flex-col">
              {/* Dedicated Individual Portal Banner (No cross-portal tabs) */}
              <div className={`px-6 sm:px-7 pt-6 pb-5 bg-gradient-to-r ${activePortal.headerTint} border-b border-slate-200/80`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm ${
                        portal === 'partner'
                          ? 'bg-gradient-to-br from-teal-700 to-emerald-600'
                          : portal === 'customer'
                          ? 'bg-gradient-to-br from-indigo-700 to-violet-600'
                          : 'bg-gradient-to-br from-[#0F2557] to-[#2563EB]'
                      }`}
                    >
                      {portal === 'partner' ? (
                        <Handshake className="w-5 h-5" />
                      ) : portal === 'customer' ? (
                        <UserCheck className="w-5 h-5" />
                      ) : (
                        <ShieldCheck className="w-5 h-5" />
                      )}
                    </div>
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                        {portal === 'customer'
                          ? 'Customer Login'
                          : portal === 'partner'
                          ? 'Partner Login'
                          : portal === 'employee'
                          ? 'Employee Login'
                          : 'Admin Login'}
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">{activePortal.subtitle}</p>
                    </div>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-200/60 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700">
                    {portal === 'customer'
                      ? 'Client Advisory Portal'
                      : portal === 'partner'
                      ? 'Channel Partner Portal'
                      : portal === 'employee'
                      ? 'Internal Staff Access'
                      : 'Private Administrator Access'}
                  </span>
                  <button
                    type="button"
                    onClick={goToPortalHub}
                    className="font-semibold text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    ← All Portals
                  </button>
                </div>
              </div>

              <CardContent className="p-6 sm:p-7 flex-1 flex flex-col justify-between gap-5">
              {errorMsg && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 leading-relaxed font-medium">
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 leading-relaxed font-medium">
                  {infoMsg}
                </div>
              )}

              {/* Email Verification Gate */}
              {needsEmailVerification ? (
                <div className="space-y-4 rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-blue-50/50 to-emerald-50/40 p-5">
                  <div className="flex items-start gap-3">
                    <MailCheck className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Verify Your Email Address
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        A Firebase verification link was sent to{' '}
                        <span className="font-semibold text-slate-900">
                          {needsEmailVerification.email}
                        </span>
                        . Verify your email before entering the portal.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={handleCheckVerification} disabled={loading}>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{loading ? 'Checking...' : 'I Verified My Email'}</span>
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        resendVerification().then(() => notify('Verification email resent.'))
                      }
                      disabled={loading}
                    >
                      Resend Link
                    </Button>
                    <Button variant="ghost" onClick={cancelPendingOnboarding} disabled={loading}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : mode === 'login' ? (
                <div className="flex-1 flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    {/* Primary Google Sign-In */}
                    <Button
                      type="button"
                      className={`w-full h-11 font-semibold border-0 shadow-sm ${activePortal.primaryBtn}`}
                      onClick={handleGoogleSignIn}
                      disabled={loading}
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#FFFFFF"
                          d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                        />
                      </svg>
                      <span>
                        {loading
                          ? 'Authenticating...'
                          : `Continue with Google (${portal.charAt(0).toUpperCase() + portal.slice(1)} Portal)`}
                      </span>
                    </Button>

                    <p className="text-[11px] text-slate-500 text-center">{activePortal.note}</p>

                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <span className="w-full border-t border-slate-200" />
                      </div>
                      <div className="relative flex justify-center text-xs">
                        <span className="bg-white px-2.5 text-slate-400">
                          Or sign in with email &amp; password
                        </span>
                      </div>
                    </div>

                    <form onSubmit={handleEmailLogin} className="space-y-3.5">
                      <div>
                        <Label>Email Address</Label>
                        <Input
                          required
                          type="email"
                          placeholder={
                            portal === 'admin'
                              ? 'admin@myscore.ind.in'
                              : portal === 'partner'
                              ? 'partner@firm.in'
                              : 'client@email.com'
                          }
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label>Password</Label>
                        <Input
                          required
                          type="password"
                          placeholder="Enter password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </div>
                      <Button type="submit" variant="outline" className="w-full" disabled={loading}>
                        <Lock className="w-3.5 h-3.5 text-indigo-700" />
                        <span>
                          {portal === 'customer'
                            ? 'Sign In to Customer Portal'
                            : portal === 'partner'
                            ? 'Sign In to Partner Portal'
                            : 'Sign In with Email'}
                        </span>
                      </Button>
                    </form>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-600 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setErrorMsg('');
                        }}
                        className="inline-flex items-center gap-1 text-indigo-700 hover:underline cursor-pointer font-medium"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Forgot / Reset Password</span>
                      </button>

                      {portal !== 'admin' && portal !== 'employee' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('register');
                            setErrorMsg('');
                          }}
                          className={`inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer ${
                            portal === 'partner' ? 'text-emerald-700' : 'text-indigo-700'
                          }`}
                        >
                          <span>
                            {portal === 'partner'
                              ? 'Register as Channel Partner'
                              : 'Create Customer Account'}
                          </span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => switchPortal(portal === 'admin' ? 'employee' : 'admin')}
                          className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          <span>
                            {portal === 'admin' ? 'Staff / Employee Sign-In' : '← Back to Admin Login'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs items-stretch">
                    {portal === 'customer' ? (
                      <>
                        <div className="rounded-lg bg-indigo-50/70 border border-indigo-100 p-3 h-full">
                          <p className="font-semibold text-indigo-900">Credit Reports</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            View uploaded CIBIL &amp; Bureau reports
                          </p>
                        </div>
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-3 h-full">
                          <p className="font-semibold text-emerald-900">Dispute Tracking</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Monitor active bureau corrections
                          </p>
                        </div>
                        <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-3 h-full">
                          <p className="font-semibold text-blue-900">Document Vault</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Upload KYC &amp; download analysis PDFs
                          </p>
                        </div>
                        <div className="rounded-lg bg-amber-50/70 border border-amber-100 p-3 h-full">
                          <p className="font-semibold text-amber-900">Payments &amp; GST</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            View advisory plans &amp; tax invoices
                          </p>
                        </div>
                      </>
                    ) : portal === 'partner' ? (
                      <>
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-3 h-full">
                          <p className="font-semibold text-emerald-900">Client Onboarding</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Register and manage your own customers
                          </p>
                        </div>
                        <div className="rounded-lg bg-teal-50/70 border border-teal-100 p-3 h-full">
                          <p className="font-semibold text-teal-900">KYC &amp; Bureau Uploads</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Submit client credit PDFs &amp; ID proofs
                          </p>
                        </div>
                        <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-3 h-full">
                          <p className="font-semibold text-blue-900">Application Progress</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Track case review &amp; dispute status
                          </p>
                        </div>
                        <div className="rounded-lg bg-amber-50/70 border border-amber-100 p-3 h-full">
                          <p className="font-semibold text-amber-900">Commission Ledger</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Monitor payouts &amp; monthly statements
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-3 h-full">
                          <p className="font-semibold text-blue-900">Executive CRM</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Manage leads, partners, clients &amp; staff
                          </p>
                        </div>
                        <div className="rounded-lg bg-indigo-50/70 border border-indigo-100 p-3 h-full">
                          <p className="font-semibold text-indigo-900">Manual Credit Audits</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            CIBIL, Experian, Equifax &amp; CRIF reports
                          </p>
                        </div>
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-3 h-full">
                          <p className="font-semibold text-emerald-900">Dispute Resolution</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Tradeline errors &amp; lender escalations
                          </p>
                        </div>
                        <div className="rounded-lg bg-amber-50/70 border border-amber-100 p-3 h-full">
                          <p className="font-semibold text-amber-900">GST Billing &amp; Audit</p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Verify payments, commissions &amp; logs
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ) : mode === 'register' && portal === 'partner' ? (
                <form onSubmit={handlePartnerSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label>Full Name *</Label>
                      <Input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Firm / Business Name *</Label>
                      <Input
                        required
                        value={firmName}
                        onChange={(e) => setFirmName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Mobile Number *</Label>
                      <Input required value={mobile} onChange={(e) => setMobile(e.target.value)} />
                    </div>
                    <div>
                      <Label>WhatsApp Number</Label>
                      <Input
                        value={whatsappNumber}
                        onChange={(e) => setWhatsappNumber(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Email Address *</Label>
                      <Input
                        required
                        type="email"
                        disabled={Boolean(pendingGooglePartner)}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>PAN Number *</Label>
                      <Input
                        required
                        placeholder="ABCDE1234F"
                        value={panNumber}
                        onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                      />
                    </div>
                    <div>
                      <Label>State *</Label>
                      <Input
                        required
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>District *</Label>
                      <Input
                        required
                        value={district}
                        onChange={(e) => setDistrict(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Bank Account No.</Label>
                      <Input
                        value={bankAccountNumber}
                        onChange={(e) => setBankAccountNumber(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>IFSC Code</Label>
                      <Input
                        placeholder="SBIN0001234"
                        value={ifscCode}
                        onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Business Address *</Label>
                    <Input
                      required
                      value={businessAddress}
                      onChange={(e) => setBusinessAddress(e.target.value)}
                    />
                  </div>
                  {!pendingGooglePartner && (
                    <div>
                      <Label>Create Portal Password (min 8 chars) *</Label>
                      <Input
                        required
                        type="password"
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  )}
                  <Button type="submit" variant="emerald" className="w-full" disabled={loading}>
                    {loading
                      ? 'Submitting Partner KYC...'
                      : pendingGooglePartner
                      ? 'Submit Partner KYC & Enter Portal'
                      : 'Register Partner Account'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      if (pendingGooglePartner) cancelPendingOnboarding();
                      setMode('login');
                    }}
                    className="text-xs text-emerald-700 font-medium hover:underline cursor-pointer"
                  >
                    ← Back to Partner Sign In
                  </button>
                </form>
              ) : mode === 'register' && portal === 'customer' ? (
                <form onSubmit={handleCustomerSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label>Full Name *</Label>
                      <Input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Mobile Number *</Label>
                      <Input required value={mobile} onChange={(e) => setMobile(e.target.value)} />
                    </div>
                    <div>
                      <Label>Email Address *</Label>
                      <Input
                        required
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>City</Label>
                      <Input value={city} onChange={(e) => setCity(e.target.value)} />
                    </div>
                    <div>
                      <Label>State</Label>
                      <Input value={stateName} onChange={(e) => setStateName(e.target.value)} />
                    </div>
                    <div>
                      <Label>Employment Type</Label>
                      <Select
                        value={employmentType}
                        onChange={(e) => setEmploymentType(e.target.value)}
                      >
                        <option value="Salaried">Salaried</option>
                        <option value="Self-Employed">Self-Employed</option>
                        <option value="Business">Business Owner</option>
                        <option value="Professional">Professional</option>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label>Occupation</Label>
                    <Input value={occupation} onChange={(e) => setOccupation(e.target.value)} />
                  </div>
                  <div>
                    <Label>Create Password (min 8 chars) *</Label>
                    <Input
                      required
                      type="password"
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-600 pt-1">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-0.5 accent-indigo-700"
                    />
                    <span>
                      I authorize MyscoreIndia Credit Solutions to review manually uploaded credit
                      reports for educational advisory and dispute documentation purposes.
                    </span>
                  </label>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Creating Client Account...' : 'Create Customer Account'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="text-xs text-indigo-700 font-medium hover:underline cursor-pointer"
                  >
                    ← Back to Customer Sign In
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-3">
                  <p className="text-xs text-slate-600">
                    Enter your registered email address and Firebase will send a secure password
                    reset link.
                  </p>
                  <div>
                    <Label>Registered Email *</Label>
                    <Input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="text-xs text-blue-800 font-medium hover:underline cursor-pointer"
                  >
                    ← Back to Sign In
                  </button>
                </form>
              )}
            </CardContent>
          </Card>
          )}
        </div>
      </main>

      <footer className="bg-[#0A1B42] text-blue-100/90 border-t border-blue-900/50 px-6 py-4 text-xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            © {new Date().getFullYear()} {BRAND.name}. {BRAND.address}
          </span>
          <span className="text-amber-300 font-medium">{BRAND.website}</span>
        </div>
      </footer>
    </div>
  );
}
