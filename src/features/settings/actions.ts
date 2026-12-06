import type { ReportQuery, ReportRange } from '../../../shared/schemas/reports';
import type {
  AuditLogEntry,
  BackupStatus,
  OrganizationSettings,
  ServerReportName,
  ServerReports,
  SalesSummary,
  Voucher,
  VoucherChannel,
  VoucherType,
} from '../../../shared/types';
import { jsonRequest } from '../../api/client';
import type { WorkspaceApi } from '../../app/workspace';
import { saveFile } from '../../download';
import { translations } from '../../i18n';
import type { AuditLogPage, AuditLogQuery } from './AuditLogView';

export interface VoucherPayload {
  voucher_type: VoucherType;
  payment_channel: VoucherChannel;
  party_name: string;
  category: string;
  amount: number;
  notes: string;
  voucher_date: string;
}

/**
 * The reports & settings screen's saves (R4.6e, moved from App.tsx
 * unchanged): the settings, the logo, vouchers, and the audit log's pages;
 * since R8.6 the backup and its status.
 */
export function settingsActions(api: WorkspaceApi) {
  const t = translations[api.lang];
  return {
    updateSettings: async (payload: Partial<OrganizationSettings>): Promise<boolean> => {
      const body = await api.call<{ settings?: OrganizationSettings }>('/api/settings', jsonRequest('PUT', payload), 'Failed to update settings');
      if (!body) return false;
      api.merge({ settings: body.settings });
      api.notify(t.settingsSaved);
      return true;
    },

    /** The restaurant's logo (owner, 2026-11-30): its own API v1 routes; the answer is the settings. */
    uploadLogo: async (image: string): Promise<boolean> => {
      const body = await api.call<{ data?: OrganizationSettings }>('/api/v1/settings/logo', jsonRequest('PUT', { image }), t.logoSaveFailed);
      if (!body?.data) return false;
      api.merge({ settings: body.data });
      api.notify(t.logoSaved);
      return true;
    },

    removeLogo: async (): Promise<boolean> => {
      const body = await api.call<{ data?: OrganizationSettings }>('/api/v1/settings/logo', { method: 'DELETE' }, t.logoRemoveFailed);
      if (!body?.data) return false;
      api.merge({ settings: body.data });
      api.notify(t.logoRemoved);
      return true;
    },

    createVoucher: async (payload: VoucherPayload): Promise<boolean> => {
      const body = await api.call<{ vouchers?: Voucher[] }>('/api/vouchers', jsonRequest('POST', payload), 'Failed to save voucher');
      if (!body) return false;
      api.merge({ vouchers: body.vouchers });
      api.notify(t.voucherSaved);
      return true;
    },

    // Vouchers are voided with a reason, never deleted (R1.8).
    voidVoucher: async (id: number, reason: string): Promise<boolean> => {
      const body = await api.call<{ vouchers?: Voucher[] }>(`/api/vouchers/${id}/void`, jsonRequest('POST', { reason }), 'Failed to void voucher');
      if (!body) return false;
      api.merge({ vouchers: body.vouchers });
      api.notify(t.voucherVoided);
      return true;
    },

    /** One page of the audit log (R3.4, GET /api/v1/audit-logs); null after a failure, already reported. */
    loadAuditLogs: async (query: AuditLogQuery): Promise<AuditLogPage | null> => {
      const params = new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize) });
      if (query.from) params.set('from', query.from);
      if (query.to) params.set('to', query.to);
      if (query.userId) params.set('user_id', String(query.userId));
      if (query.action) params.set('action', query.action);
      const body = await api.call<{ data: AuditLogEntry[]; meta?: { total?: number } }>(`/api/v1/audit-logs?${params.toString()}`, {}, t.auditLoadFailed);
      return body ? { rows: body.data, total: body.meta?.total ?? body.data.length } : null;
    },

    /** The sales summary of a period, computed by the server (R6.1, GET /api/v1/reports/sales-summary); null after a failure, already reported. */
    /** A report of a period computed by the server (R6.1b/c, GET /api/v1/reports/<name>); null after a failure, already reported. */
    loadReport: async <K extends ServerReportName>(name: K, period: ReportQuery): Promise<ServerReports[K] | null> => {
      const query = new URLSearchParams({
        ...(period.from ? { from: period.from } : {}),
        ...(period.to ? { to: period.to } : {}),
        ...(period.productId ? { product_id: String(period.productId) } : {}),
      }).toString();
      const body = await api.call<{ data: ServerReports[K] }>(`/api/v1/reports/${name}${query ? `?${query}` : ''}`, {}, t.reportLoadFailed);
      return body?.data ?? null;
    },

    loadSalesSummary: async (range: ReportRange): Promise<SalesSummary | null> => {
      const params = new URLSearchParams({ from: range.from, to: range.to });
      const body = await api.call<{ data: SalesSummary }>(`/api/v1/reports/sales-summary?${params.toString()}`, {}, t.summaryLoadFailed);
      return body?.data ?? null;
    },

    /** A backup of the whole database (R8.6, POST /api/v1/backups), saved to the device's downloads under the server's name. */
    downloadBackup: async (): Promise<boolean> => {
      const file = await api.file('/api/v1/backups', { method: 'POST' }, t.backupFailed);
      if (!file) return false;
      saveFile(file.blob, file.name);
      api.notify(t.backupDownloaded(file.name));
      return true;
    },

    /** The latest backup downloaded (GET /api/v1/backups/status); null after a failure, already reported. */
    loadBackupStatus: async (): Promise<BackupStatus | null> => {
      const body = await api.call<{ data: BackupStatus }>('/api/v1/backups/status', {}, t.backupStatusFailed);
      return body?.data ?? null;
    },
  };
}
