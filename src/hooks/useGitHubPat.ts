import { useCallback, useState } from 'react';
import { GitHubUser } from '../types/ide';

export type AuthIntent = 'create' | 'import' | null;

export function useGitHubPat(onPostConnectIntent?: (intent: AuthIntent) => void) {
  // Stored strictly in browser React memory (cleared on page refresh or disconnect)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<GitHubUser | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const connected = Boolean(token && user);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  }, [token]);

  const connectWithToken = useCallback(
    async (rawToken: string, intent: AuthIntent = null): Promise<boolean> => {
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
          headers: {
            Authorization: `Bearer ${cleaned}`,
            'X-Requested-With': 'ipad-ide',
          },
        });
        const data = (await res.json()) as {
          user?: GitHubUser;
          error?: string;
        };
        if (!res.ok || !data.user) {
          throw new Error(data.error || 'Invalid GitHub token');
        }
        setToken(cleaned);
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
    setUser(null);
    setAuthError(null);
  }, []);

  return {
    token,
    connected,
    user,
    connecting,
    authError,
    setAuthError,
    getAuthHeaders,
    connectWithToken,
    disconnectGitHub,
  };
}
