import { BarChart3, ScrollText, Settings2, Users } from 'lucide-react';
import type {
  AuthUser,
  Customer,
  Invoice,
  Language,
  ManagedUser,
  OrganizationSettings,
  Product,
  Purchase,
  RoleRecord,
  StockMovement,
  Supplier,
  Voucher,
} from '../../../shared/types';
import { hasPermission } from '../../../shared/permissions';
import { ReportsCenterView } from '../../components/ReportsCenterView';
import type { ReportRange } from '../../../shared/schemas/reports';
import type { BackupStatus, SalesSummary } from '../../../shared/types';
import { SalesSummaryPanel } from '../reports/SalesSummaryPanel';
import type { LoadReport } from '../reports/server-reports';
import { LanguageContext } from '../../i18n-context';
import { Tabs, type TabItem } from '../../ui';
import type { StockMovementPayload } from '../inventory/types';
import type { RolePayload, UserPayload, UserUpdate } from '../users/types';
import { UsersPermissionsView } from '../users/UsersPermissionsView';
import type { VoucherPayload } from './actions';
import { AuditLogView, type AuditLogPage, type AuditLogQuery } from './AuditLogView';
import { BackupSettings } from './BackupSettings';
import { SettingsForm, settingsFormKey } from './SettingsForm';
import { settingsMessages } from './messages';

export type ReportsSettingsSubTab = 'reports' | 'settings' | 'users' | 'audit';

interface InvoicesSettingsViewProps {
  lang: Language;
  currentUser: AuthUser;
  /** The open tab: the link decides it (R4.2: /reports, /settings, /users, /audit). */
  tab: ReportsSettingsSubTab;
  onTabChange: (tab: ReportsSettingsSubTab) => void;
  settings: OrganizationSettings;
  invoices: Invoice[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  purchases: Purchase[];
  movements: StockMovement[];
  vouchers: Voucher[];
  users: ManagedUser[];
  roles: RoleRecord[];
  onCreateVoucher: (payload: VoucherPayload) => Promise<boolean>;
  onVoidVoucher: (id: number, reason: string) => Promise<boolean>;
  onStockMovement: (payload: StockMovementPayload & { reference_no?: string }) => Promise<boolean>;
  onUpdateSettings: (payload: Partial<OrganizationSettings>) => Promise<boolean>;
  onCreateUser: (payload: UserPayload) => Promise<boolean>;
  onUpdateUser: (id: number, payload: UserUpdate) => Promise<boolean>;
  onDeleteUser: (id: number) => Promise<boolean>;
  onCreateRole: (payload: RolePayload) => Promise<RoleRecord | null>;
  onUpdateRole: (id: number, payload: RolePayload) => Promise<boolean>;
  onDeleteRole: (id: number) => Promise<boolean>;
  onUploadLogo: (dataUrl: string) => Promise<boolean>;
  onRemoveLogo: () => Promise<boolean>;
  /** One page of the audit log (R3.4); null when the request failed. */
  onLoadAuditLogs: (query: AuditLogQuery) => Promise<AuditLogPage | null>;
  /** The sales summary computed by the server (R6.1); shown above the reports when given. */
  onLoadSalesSummary?: (range: ReportRange) => Promise<SalesSummary | null>;
  /** The reports computed by the server (R6.1b/c, 2026-12-05). */
  onLoadReport: LoadReport;
  /** The backup (R8.6): download one, and when the latest was taken. */
  onDownloadBackup: () => Promise<boolean>;
  onLoadBackupStatus: () => Promise<BackupStatus | null>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

/**
 * Reports, the restaurant's settings, users & permissions, and the audit log
 * (R4.6e, moved from src/components). Which tab may open is the router's
 * decision (src/routes.ts); a tab the user may not open is never routed here.
 */
export function InvoicesSettingsView(props: InvoicesSettingsViewProps) {
  const { lang, currentUser, tab, onTabChange, settings, users } = props;
  const t = settingsMessages[lang];
  const pageSize = settings.table_page_size || 10;

  const canReports = hasPermission(currentUser, 'reports.view');
  const canSettings = hasPermission(currentUser, 'settings.manage');
  const canUsers = hasPermission(currentUser, 'users.manage');
  const canAudit = hasPermission(currentUser, 'audit.view');

  const tabs: Array<TabItem<ReportsSettingsSubTab>> = [];
  if (canReports) tabs.push({ value: 'reports', label: t.reportsTab, icon: <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" /> });
  if (canSettings) tabs.push({ value: 'settings', label: t.settingsTab, icon: <Settings2 className="w-3.5 h-3.5" aria-hidden="true" /> });
  if (canUsers) tabs.push({ value: 'users', label: t.usersTab, icon: <Users className="w-3.5 h-3.5" aria-hidden="true" /> });
  if (canAudit) tabs.push({ value: 'audit', label: t.auditTab, icon: <ScrollText className="w-3.5 h-3.5" aria-hidden="true" /> });

  // The address the receipts' QR codes use now (the saved one, or this site).
  const baseUrl = settings.public_base_url.trim().replace(/\/+$/, '') || window.location.origin;

  return (
    <LanguageContext.Provider value={lang}>
      <div className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.title}</h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
              <span>{t.subtitle}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{t.paperWidth(settings.thermal_width_mm || 80)}</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono truncate max-w-xs">
                {baseUrl}
              </span>
            </div>
          </div>
          <Tabs items={tabs} value={tab} onChange={onTabChange} label={t.sections} />
        </div>

        {tab === 'reports' && canReports ? (
          <div className="space-y-6">
          {props.onLoadSalesSummary && <SalesSummaryPanel pageSize={pageSize} onLoad={props.onLoadSalesSummary} />}
          <ReportsCenterView
            lang={lang}
            currentUser={currentUser}
            settings={settings}
            products={props.products}
            onCreateVoucher={props.onCreateVoucher}
            onVoidVoucher={props.onVoidVoucher}
            onStockMovement={props.onStockMovement}
            onNotify={props.onNotify}
            onLoadReport={props.onLoadReport}
          />
          </div>
        ) : tab === 'audit' && canAudit ? (
          <AuditLogView lang={lang} users={users} pageSize={pageSize} onLoad={props.onLoadAuditLogs} />
        ) : tab === 'users' && canUsers ? (
          <UsersPermissionsView
            lang={lang}
            currentUser={currentUser}
            users={users}
            roles={props.roles}
            pageSize={pageSize}
            onCreateUser={props.onCreateUser}
            onUpdateUser={props.onUpdateUser}
            onDeleteUser={props.onDeleteUser}
            onCreateRole={props.onCreateRole}
            onUpdateRole={props.onUpdateRole}
            onDeleteRole={props.onDeleteRole}
          />
        ) : (
          <div className="space-y-6">
            <SettingsForm
              // A save that changes the settings starts a fresh draft from them.
              key={settingsFormKey(settings)}
              lang={lang}
              settings={settings}
              onSave={props.onUpdateSettings}
              onUploadLogo={props.onUploadLogo}
              onRemoveLogo={props.onRemoveLogo}
              onNotify={props.onNotify}
            />
            <BackupSettings onDownload={props.onDownloadBackup} onLoadStatus={props.onLoadBackupStatus} />
          </div>
        )}
      </div>
    </LanguageContext.Provider>
  );
}
