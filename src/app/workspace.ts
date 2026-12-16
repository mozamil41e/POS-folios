import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BootstrapPayload, Language } from '../../shared/types';
import { ApiError, createApiClient, errorMessage, type DownloadedFile } from '../api/client';

/**
 * What every screen's save functions need from the app (R4.6e): the server,
 * the workspace they update, and the message line. One contract for every
 * save (R1.6, H1): a failure (HTTP error, bad JSON or no network) is reported
 * here and the save gets null; screens clear carts, forms or windows only
 * after a confirmed success.
 */
export interface WorkspaceApi {
  /**
   * Sends a request; null after a failure, already reported in the user's
   * language unless `quiet` (a read again in the background, whose screen still
   * shows what it read before: the till's shift after a refused sale).
   */
  call: <T extends object>(url: string, init: RequestInit, fallbackError: string, options?: { quiet?: boolean }) => Promise<T | null>;
  /** Asks for a file to save (the backup, R8.6); null after a failure, already reported. */
  file: (url: string, init: RequestInit, fallbackError: string) => Promise<DownloadedFile | null>;
  /** Puts the lists a save answered into the workspace; a list the answer leaves out is kept. */
  merge: (lists: Partial<BootstrapPayload>) => void;
  notify: (text: string, tone?: 'success' | 'error') => void;
  lang: Language;
  /** The workspace as the screen last saw it. */
  data: BootstrapPayload | null;
}

/**
 * The workspace (GET /api/bootstrap) in TanStack Query's cache, per user
 * (R4.1), and the WorkspaceApi over it. A 401 ends the session; every request
 * goes through the API client (cookie session, CSRF on writes, R4.3).
 */
export function useWorkspace(options: {
  userId: number;
  lang: Language;
  notify: (text: string, tone?: 'success' | 'error') => void;
  onSessionExpired: () => void;
}) {
  const { userId, lang, notify, onSessionExpired } = options;
  const client = useMemo(() => createApiClient({ onUnauthorized: onSessionExpired }), [onSessionExpired]);
  const queryClient = useQueryClient();
  const key = useMemo(() => ['workspace', userId] as const, [userId]);
  const workspace = useQuery({ queryKey: key, queryFn: () => client.request<BootstrapPayload>('/api/bootstrap') });
  const data = workspace.data ?? null;

  const merge = useCallback(
    (lists: Partial<BootstrapPayload>) => {
      const answered = Object.fromEntries(Object.entries(lists).filter(([, value]) => value !== undefined));
      // Nothing came back: the screens keep the very same data (no re-render).
      if (Object.keys(answered).length === 0) return;
      queryClient.setQueryData<BootstrapPayload>(key, (prev) => (prev ? { ...prev, ...answered } : prev));
    },
    [queryClient, key]
  );

  const call = useCallback(
    async <T extends object>(url: string, init: RequestInit, fallbackError: string, options?: { quiet?: boolean }): Promise<T | null> => {
      const quiet = options?.quiet === true;
      try {
        const body = await client.request<T | null>(url, init);
        // An answer without a body is a failure for a save (as before R4.1).
        if (body === null && !quiet) notify(fallbackError, 'error');
        return body;
      } catch (err) {
        // A 401 already ended the session; anything else is said in the user's language (R1.10).
        if (!quiet && !(err instanceof ApiError && err.status === 401)) notify(errorMessage(err, lang, fallbackError), 'error');
        return null;
      }
    },
    [client, notify, lang]
  );

  const file = useCallback(
    async (url: string, init: RequestInit, fallbackError: string): Promise<DownloadedFile | null> => {
      try {
        return await client.file(url, init);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401)) notify(errorMessage(err, lang, fallbackError), 'error');
        return null;
      }
    },
    [client, notify, lang]
  );

  const api: WorkspaceApi = { call, file, merge, notify, lang, data };
  return {
    api,
    client,
    data,
    loading: workspace.isPending,
    error: workspace.isError ? errorMessage(workspace.error, lang, 'Failed to load workspace data.') : null,
    reload: () => void workspace.refetch(),
  };
}
