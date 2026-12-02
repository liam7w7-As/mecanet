import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useAuthStore } from '../stores/auth.store';

const PERMISSIONS_CHANGED = 'unithor:permissions-changed';
const SESSION_CHECK_INTERVAL = 30_000;

export const notifyPermissionsChanged = (): void => {
  try {
    window.localStorage.setItem(PERMISSIONS_CHANGED, String(Date.now()));
  } catch {
    // Focus and periodic checks also work when browser storage is disabled.
  }
};

export const useSessionPermissions = (): void => {
  const userId = useAuthStore((state) => state.user?.id);
  const checkAuth = useAuthStore((state) => state.checkAuth);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return undefined;

    let pending = false;
    const refresh = () => {
      if (document.hidden || pending || useAuthStore.getState().user?.id !== userId) return;
      pending = true;
      void checkAuth().finally(() => { pending = false; });
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === PERMISSIONS_CHANGED) refresh();
    };
    const unsubscribe = useAuthStore.subscribe(({ user }, { user: previous }) => {
      if (previous && (!user || previous.id !== user.id || previous.role !== user.role)) queryClient.clear();
    });

    const interval = window.setInterval(refresh, SESSION_CHECK_INTERVAL);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      unsubscribe();
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId, checkAuth, queryClient]);
};
