import { useCallback, useEffect, useState } from 'react';
import { GitHubUser } from '../types/ide';

export type AuthIntent = 'create' | 'import' | null;

export function useGitHubPat(onPostConnectIntent?: (intent: AuthIntent) => void) {
  // Memory-only token used only when "Remember token" is unchecked;
  // when remembered, the token lives exclusively in an encrypted HttpOnly cookie.
  const [token, setToken] = useState<string | null>(null);
  const [persistedSession, setPersistedSession] = useState(false);
  const [user, setUser] = useState<GitHubUser | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const connected = Boolean(user && (persistedSession || token));

  // Automatically restore saved encrypted HttpOnly cookie session on mount
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/github/session', {
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'ipad-ide' },
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          connected?: boolean;
          persisted?: boolean;
          user?: GitHubUser | null;
        };
      })
      .then((data) => {
        if (cancelled || !data?.connected || !data.user) return;
        setUser(data.user);
        setPersistedSession(Boolean(data.persisted));
      })
      .catch(() => {
        // Ignore offline/session check failure
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'ipad-ide',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }, [token]);

  const connectWithToken = useCallback(
    async (
      rawToken: string,
      intent: AuthIntent = null,
      remember = true
    ): Promise<boolean> => {
      const cleaned = rawToken.trim();
      if (!cleaned) {
        setAuthError('Enter a GitHub Personal Access Token.');
        return false;
      }

      setConnecting(true);
      setAuthError(null);
      try {
        const res = await fetch('/api/github/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cleaned}`,
            'X-Requested-With': 'ipad-ide',
          },
          body: JSON.stringify({ remember }),
        });
        const data = (await res.json()) as {
          user?: GitHubUser;
          persisted?: boolean;
          error?: string;
        };
        if (!res.ok || !data.user) {
          throw new Error(data.error || 'Invalid GitHub token');
        }
        if (data.persisted) {
          // Token is safely stored in encrypted HttpOnly cookie; keep JS memory clean
          setToken(null);
          setPersistedSession(true);
        } else {
          setToken(cleaned);
          setPersistedSession(false);
        }
        setUser(data.user);
        setAuthError(null);
        if (intent && onPostConnectIntent) {
          onPostConnectIntent(intent);
        }
        return true;
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to verify GitHub token');
        return false;
      } finally {
        setConnecting(false);
      }
    },
    [onPostConnectIntent]
  );

  const disconnectGitHub = useCallback(() => {
    setToken(null);
    setPersistedSession(false);
    setUser(null);
    setAuthError(null);
    void fetch('/api/github/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'ipad-ide' },
    }).catch(() => {});
  }, []);

  return {
    token,
    connected,
    persistedSession,
    restoring,
    user,
    connecting,
    authError,
    setAuthError,
    getAuthHeaders,
    connectWithToken,
    disconnectGitHub,
  };
}
