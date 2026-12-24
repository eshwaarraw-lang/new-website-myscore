import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Handshake,
  UserCog,
  Target,
  FileSpreadsheet,
  FileSearch,
  Scale,
  Package,
  CreditCard,
  Coins,
  CheckSquare,
  FolderLock,
  LifeBuoy,
  BarChart3,
  Settings,
  Bell,
  LogOut,
  Menu,
  X,
  FileText,
  UserCircle,
  Landmark,
  Search,
} from 'lucide-react';
import { where } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext.tsx';
import { BRAND, formatDate } from '../../lib/utils.ts';
import { subscribeCollection, tsToIso, updateRecord } from '../../lib/crmStore.ts';

export type NavTab =
  | 'dashboard'
  | 'customers'
  | 'partners'
  | 'employees'
  | 'leads'
  | 'reports_upload'
  | 'analysis'
  | 'disputes'
  | 'packages'
  | 'payments'
  | 'commissions'
  | 'tasks'
  | 'documents'
  | 'tickets'
  | 'analytics'
  | 'settings'
  | 'profile'
  | 'loan_accounts'
  | 'invoices'
  | 'notifications';

interface NavItem {
  id: NavTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
}

export function CrmShell({
  activeTab,
  onSelectTab,
  globalSearch = '',
  onGlobalSearch,
  children,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  globalSearch?: string;
  onGlobalSearch?: (q: string) => void;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  useEffect(() => {
    if (!user?.uid) return;
    const isStaff = user.role === 'admin' || user.role === 'employee';
    const constraints = isStaff ? [] : [where('userUid', '==', user.uid)];
    const unsub = subscribeCollection('notifications', constraints, (rows) => {
      const sorted = [...rows].sort((a, b) =>
        tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt))
      );
      setNotifications(sorted);
    });
    return () => unsub();
  }, [user?.uid, user?.role]);

  const markRead = async (id: string) => {
    await updateRecord('notifications', id, { isRead: true }).catch(() => {});
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  let navItems: NavItem[] = [];
  if (user?.role === 'admin' || user?.role === 'employee') {
    navItems = [
      { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, iconColor: 'text-sky-300' },
      { id: 'leads', label: 'Leads & Enquiries', Icon: Target, iconColor: 'text-amber-300' },
      { id: 'customers', label: 'Customers', Icon: Users, iconColor: 'text-blue-300' },
      { id: 'reports_upload', label: 'Credit Reports', Icon: FileSpreadsheet, iconColor: 'text-emerald-300' },
      { id: 'analysis', label: 'Report Analysis', Icon: FileSearch, iconColor: 'text-teal-300' },
      { id: 'disputes', label: 'Disputes & Cases', Icon: Scale, iconColor: 'text-rose-300' },
      { id: 'documents', label: 'Documents', Icon: FolderLock, iconColor: 'text-indigo-300' },
      { id: 'packages', label: 'Packages & Plans', Icon: Package, iconColor: 'text-violet-300' },
      { id: 'payments', label: 'Payments & GST', Icon: CreditCard, iconColor: 'text-emerald-300' },
      { id: 'commissions', label: 'Commissions', Icon: Coins, iconColor: 'text-amber-300' },
      { id: 'partners', label: 'Partners', Icon: Handshake, iconColor: 'text-teal-300' },
      { id: 'employees', label: 'Employees', Icon: UserCog, iconColor: 'text-sky-300' },
      { id: 'tasks', label: 'Tasks & Follow-ups', Icon: CheckSquare, iconColor: 'text-orange-300' },
      { id: 'tickets', label: 'Support Desk', Icon: LifeBuoy, iconColor: 'text-rose-300' },
      { id: 'analytics', label: 'Business Reports', Icon: BarChart3, iconColor: 'text-indigo-300' },
      ...(user.role === 'admin'
        ? [{ id: 'settings' as NavTab, label: 'Admin Settings', Icon: Settings, iconColor: 'text-amber-300' }]
        : []),
    ];
  } else if (user?.role === 'partner') {
    navItems = [
      { id: 'dashboard', label: 'Partner Dashboard', Icon: LayoutDashboard, iconColor: 'text-emerald-300' },
      { id: 'customers', label: 'My Customers', Icon: Users, iconColor: 'text-sky-300' },
      { id: 'leads', label: 'My Leads', Icon: Target, iconColor: 'text-amber-300' },
      { id: 'reports_upload', label: 'Credit Reports', Icon: FileSpreadsheet, iconColor: 'text-teal-300' },
      { id: 'disputes', label: 'Bureau Dispute Status', Icon: Scale, iconColor: 'text-rose-300' },
      { id: 'documents', label: 'Customer Documents', Icon: FolderLock, iconColor: 'text-indigo-300' },
      { id: 'packages', label: 'Packages', Icon: Package, iconColor: 'text-violet-300' },
      { id: 'commissions', label: 'Commissions & Payouts', Icon: Coins, iconColor: 'text-amber-300' },
      { id: 'analytics', label: 'Partner Reports', Icon: BarChart3, iconColor: 'text-sky-300' },
      { id: 'tickets', label: 'Support Requests', Icon: LifeBuoy, iconColor: 'text-rose-300' },
      { id: 'profile', label: 'Partner Profile', Icon: UserCircle, iconColor: 'text-blue-300' },
    ];
  } else {
    navItems = [
      { id: 'dashboard', label: 'My Dashboard', Icon: LayoutDashboard, iconColor: 'text-indigo-300' },
      { id: 'profile', label: 'My Profile', Icon: UserCircle, iconColor: 'text-sky-300' },
      { id: 'reports_upload', label: 'My Credit Reports', Icon: FileSpreadsheet, iconColor: 'text-emerald-300' },
      { id: 'analysis', label: 'My Analysis Reports', Icon: FileSearch, iconColor: 'text-teal-300' },
      { id: 'loan_accounts', label: 'My Loan Accounts', Icon: Landmark, iconColor: 'text-amber-300' },
      { id: 'disputes', label: 'My Disputes', Icon: Scale, iconColor: 'text-rose-300' },
      { id: 'documents', label: 'Document Center', Icon: FolderLock, iconColor: 'text-violet-300' },
      { id: 'packages', label: 'My Service Package', Icon: Package, iconColor: 'text-indigo-300' },
      { id: 'payments', label: 'My Payments', Icon: CreditCard, iconColor: 'text-emerald-300' },
      { id: 'invoices', label: 'My Invoices', Icon: FileText, iconColor: 'text-blue-300' },
      { id: 'notifications', label: 'Notifications', Icon: Bell, iconColor: 'text-amber-300' },
      { id: 'tickets', label: 'Support Tickets', Icon: LifeBuoy, iconColor: 'text-rose-300' },
    ];
  }

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label || 'Workspace';

  const activeGradient =
    user?.role === 'partner'
      ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white font-semibold shadow-sm'
      : user?.role === 'customer'
      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-semibold shadow-sm'
      : 'bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#0EA5E9] text-white font-semibold shadow-sm';

  const avatarGradient =
    user?.role === 'partner'
      ? 'bg-gradient-to-br from-teal-600 to-emerald-600'
      : user?.role === 'customer'
      ? 'bg-gradient-to-br from-indigo-600 to-violet-600'
      : 'bg-gradient-to-br from-[#0F2557] to-[#2563EB]';

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (globalSearch.trim() && user?.role !== 'customer') {
      onSelectTab('customers');
    }
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#081538] via-[#0F2557] to-[#132E6B] text-slate-100">
      <div className="h-1 w-full spectrum-bar shrink-0" />
      {/* Brand Plate */}
      <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="bg-white rounded-lg px-2.5 py-1.5 flex items-center justify-center shadow-sm">
          <img
            src={BRAND.logoUrl}
            alt={BRAND.name}
            referrerPolicy="no-referrer"
            className="h-7 w-auto object-contain"
          />
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-blue-200 hover:text-white"
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {navItems.map(({ id, label, Icon, iconColor }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectTab(id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-150 cursor-pointer whitespace-nowrap ${
                active ? activeGradient : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : iconColor}`} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-3 border-t border-white/10 bg-[#071333]/90">
        <div className="px-2 py-1.5 mb-2">
          <p className="text-xs font-semibold text-white truncate">{user?.fullName}</p>
          <p className="text-[11px] text-amber-300/90 font-medium truncate">
            {user?.designation || user?.role?.toUpperCase()}
          </p>
          <p className="text-[10px] text-blue-200/75 truncate">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-white bg-white/10 border border-white/15 hover:bg-rose-600/80 hover:border-rose-400/40 cursor-pointer transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen ambient-mesh flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen shadow-lg z-20">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-full h-full z-10">{SidebarContent}</div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200/85">
          <div className="h-1 w-full spectrum-bar" />
          <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50"
                aria-label="Open menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-semibold text-blue-800 hidden sm:inline">MyscoreIndia</span>
                <span className="text-slate-300 hidden sm:inline">/</span>
                <h1 className="font-display font-bold text-slate-900 truncate">{activeLabel}</h1>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 relative">
              {user?.role !== 'customer' && onGlobalSearch && (
                <form onSubmit={handleQuickSearchSubmit} className="hidden md:block relative">
                  <Search className="w-3.5 h-3.5 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    placeholder="Search customers, leads, PAN..."
                    value={globalSearch}
                    onChange={(e) => onGlobalSearch(e.target.value)}
                    className="h-9 w-64 rounded-lg border border-slate-200 bg-slate-50/90 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </form>
              )}

              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-blue-50 hover:border-blue-300 cursor-pointer transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4 text-indigo-700" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.5 text-[10px] font-mono font-bold bg-gradient-to-r from-rose-600 to-amber-500 text-white rounded-full leading-none shadow-xs">
                    {unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSelectTab('profile')}
                className="hidden sm:flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50/70 hover:border-blue-300 text-xs font-medium text-slate-700 cursor-pointer transition-colors"
              >
                <span
                  className={`w-6 h-6 rounded-full ${avatarGradient} text-white flex items-center justify-center text-[11px] font-bold shadow-xs`}
                >
                  {(user?.fullName || 'U').charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[120px] truncate font-semibold text-slate-800">
                  {user?.fullName}
                </span>
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-2xl z-40 overflow-hidden">
                  <div className="h-1 w-full spectrum-bar" />
                  <div className="px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-blue-50/60 to-indigo-50/40 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500">No notifications recorded yet.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <div
                          key={n.id}
                          onClick={() => markRead(n.id)}
                          className={`p-3.5 text-xs cursor-pointer hover:bg-blue-50/40 transition-colors ${
                            n.isRead ? 'bg-white text-slate-500' : 'bg-blue-50/50 text-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            <span className="text-[11px] text-slate-400 font-mono">
                              {formatDate(tsToIso(n.createdAt))}
                            </span>
                          </div>
                          <p className="text-slate-600">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
