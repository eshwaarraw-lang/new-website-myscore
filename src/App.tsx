/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LoginPortals } from './components/auth/LoginPortals.tsx';
import { CrmShell, NavTab } from './components/layout/CrmShell.tsx';
import { AdminDashboardView } from './components/views/AdminDashboardView.tsx';
import {
  CustomerDashboardView,
  PartnerDashboardView,
  ProfileAndSecurityView,
} from './components/views/PartnerAndCustomerDashboards.tsx';
import { CustomersView } from './components/views/CustomersView.tsx';
import {
  EmployeesView,
  LeadsView,
  PartnersView,
} from './components/views/PartnersEmployeesLeadsView.tsx';
import {
  CreditReportsView,
  ReportAnalysisView,
} from './components/views/CreditReportsAndAnalysisView.tsx';
import { DisputesView } from './components/views/DisputesView.tsx';
import {
  CommissionsView,
  PackagesView,
  PaymentsInvoicesView,
} from './components/views/FinanceAndCommissionsView.tsx';
import {
  AdminSettingsView,
  BusinessReportsView,
  DocumentsView,
  NotificationsView,
  TasksView,
  TicketsView,
} from './components/views/OperationsAndSettingsView.tsx';

function CrmWorkspace() {
  const { user, authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');

  useEffect(() => {
    setActiveTab('dashboard');
    setGlobalSearch('');
    if (typeof window !== 'undefined' && !authLoading) {
      const path = window.location.pathname.toLowerCase();
      if (user) {
        if (path === '/' || path.endsWith('-login')) {
          window.history.replaceState(null, '', '/dashboard');
        }
      } else if (path === '/dashboard') {
        window.history.replaceState(null, '', '/customer-login');
      }
    }
  }, [user, authLoading]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 rounded-full border-2 border-blue-800 border-t-transparent animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-600">Loading MyscoreIndia CRM session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPortals />;
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        if (user.role === 'partner') return <PartnerDashboardView onNavigate={setActiveTab} />;
        if (user.role === 'customer') return <CustomerDashboardView onNavigate={setActiveTab} />;
        return <AdminDashboardView onNavigate={setActiveTab} />;
      case 'profile':
        return <ProfileAndSecurityView />;
      case 'customers':
        return <CustomersView initialSearch={globalSearch} />;
      case 'partners':
        return <PartnersView />;
      case 'employees':
        return <EmployeesView />;
      case 'leads':
        return <LeadsView initialSearch={globalSearch} />;
      case 'reports_upload':
        return <CreditReportsView />;
      case 'analysis':
        return <ReportAnalysisView />;
      case 'loan_accounts':
        return <ReportAnalysisView accountsOnly />;
      case 'disputes':
        return <DisputesView />;
      case 'documents':
        return <DocumentsView />;
      case 'packages':
        return <PackagesView />;
      case 'payments':
        return <PaymentsInvoicesView />;
      case 'invoices':
        return <PaymentsInvoicesView invoicesOnly />;
      case 'commissions':
        return <CommissionsView />;
      case 'tasks':
        return <TasksView />;
      case 'tickets':
        return <TicketsView />;
      case 'notifications':
        return <NotificationsView />;
      case 'analytics':
        return <BusinessReportsView />;
      case 'settings':
        return <AdminSettingsView />;
      default:
        return <AdminDashboardView onNavigate={setActiveTab} />;
    }
  };

  return (
    <CrmShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      globalSearch={globalSearch}
      onGlobalSearch={setGlobalSearch}
    >
      {renderContent()}
    </CrmShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <CrmWorkspace />
      </AuthProvider>
    </ErrorBoundary>
  );
}
