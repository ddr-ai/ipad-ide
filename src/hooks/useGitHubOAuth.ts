import { useCallback, useEffect, useRef, useState } from 'react';
import { GitHubUser } from '../types/ide';
import { isTrustedOAuthOrigin } from '../lib/oauthOrigin';

export type AuthIntent = 'create' | 'import' | null;

export function useGitHubOAuth(onPostConnectIntent?: (intent: AuthIntent) => void) {
  const [connected, setConnected] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [user, setUser] = useState<GitHubUser | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [prefetchedAuthUrl, setPrefetchedAuthUrl] = useState<string | null>(null);
  const [redirectUri, setRedirectUri] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pendingIntentRef = useRef<AuthIntent>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const refreshAuthStatus = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        connected: boolean;
        configured?: boolean;
        redirectUri?: string;
        user?: GitHubUser;
      };
      const isConn = Boolean(data.connected);
      setConnected(isConn);
      setAuthConfiguredState(data.configured !== false);
      if (data.redirectUri) {
        setRedirectUri(data.redirectUri);
      }
      setUser(data.user ?? null);
      return isConn;
    } catch {
      return false;
    }
  }, []);

  const setAuthConfiguredState = (val: boolean) => {
    setConfigured(val);
  };

  const prefetchAuthUrl = useCallback(async () => {
    if (connected || !configured) {
      setPrefetchedAuthUrl(null);
      return;
    }
    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      if (!response.ok) return;
      const data = (await response.json()) as { url?: string; redirectUri?: string };
      if (data.redirectUri) {
        setRedirectUri(data.redirectUri);
      }
      if (data.url) {
        setPrefetchedAuthUrl(data.url);
      }
    } catch {
      // Fall back to on-demand fetch on click
    }
  }, [connected, configured]);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  useEffect(() => {
    void prefetchAuthUrl();
  }, [prefetchAuthUrl]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(null);
        const intent = pendingIntentRef.current;
        pendingIntentRef.current = null;
        void refreshAuthStatus().then((ok) => {
          if (ok && onPostConnectIntent) {
            onPostConnectIntent(intent);
          }
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        pendingIntentRef.current = null;
        setConnecting(false);
        setAuthError(String(event.data.error || 'GitHub authentication failed'));
        void prefetchAuthUrl();
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onPostConnectIntent, prefetchAuthUrl, refreshAuthStatus]);

  const openAuthPopup = (url: string) => {
    const popup = window.open(url, 'github_oauth_popup', 'width=600,height=720');
    if (!popup) {
      pendingIntentRef.current = null;
      setConnecting(false);
      setAuthError('Popups were blocked. Please allow popups for this site to connect GitHub.');
      return;
    }

    popupRef.current = popup;
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      if (!popup.closed) return;
      stopPolling();
      popupRef.current = null;
      setConnecting(false);
      const isNowConnected = await refreshAuthStatus();
      const intent = pendingIntentRef.current;
      pendingIntentRef.current = null;
      if (isNowConnected && onPostConnectIntent) {
        onPostConnectIntent(intent);
        return;
      }
      void prefetchAuthUrl();
    }, 500);
  };

  const connectGitHub = async (intent: AuthIntent = null): Promise<'needs_setup' | 'started'> => {
    if (!configured) {
      return 'needs_setup';
    }

    setAuthError(null);
    pendingIntentRef.current = intent;
    setConnecting(true);

    if (prefetchedAuthUrl) {
      const urlToOpen = prefetchedAuthUrl;
      setPrefetchedAuthUrl(null);
      openAuthPopup(urlToOpen);
      return 'started';
    }

    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await response.json()) as {
        url?: string;
        redirectUri?: string;
        error?: string;
      };
      if (data.redirectUri) {
        setRedirectUri(data.redirectUri);
      }
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Failed to start GitHub OAuth');
      }
      openAuthPopup(data.url);
      return 'started';
    } catch (err) {
      pendingIntentRef.current = null;
      setConnecting(false);
      setAuthError(err instanceof Error ? err.message : 'GitHub OAuth error');
      return 'started';
    }
  };

  const disconnectGitHub = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      setConnected(false);
      setUser(null);
      pendingIntentRef.current = null;
    }
  };

  return {
    connected,
    configured,
    redirectUri,
    user,
    connecting,
    authError,
    setAuthError,
    connectGitHub,
    disconnectGitHub,
    refreshAuthStatus,
  };
}
