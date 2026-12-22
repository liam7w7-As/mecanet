import { LogOut, PanelLeft, UserRound, X } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';

import { getSidebarGroups } from './navigation';
import NotificationBell from './NotificationBell';
import { useLogoutMutation } from '../../hooks/useAuth';
import { useDashboardSummary } from '../../hooks/useDashboard';
import { getMobilePrimaryItems } from '../../hooks/useShellNavigation';
import { APP_ROUTES, hasRouteAccess } from '../../lib/route-access';
import { useAuthStore } from '../../stores/auth.store';
import PwaInstallButton from '../pwa/PwaInstallButton';
import PwaUpdateButton from '../pwa/PwaUpdateButton';

import type { BadgeKey } from './navigation';

interface Props {
  onClose: () => void;
  onProfile: () => void;
  panelRef: (node: HTMLElement | null) => void;
}

export default function MobileMoreSheet({ onClose, onProfile, panelRef }: Props) {
  const user = useAuthStore((state) => state.user);
  const logout = useLogoutMutation();
  const dashboardQuery = useDashboardSummary(user);
  const inbox = dashboardQuery.data?.operationalInbox;
  const badgeCounts: Record<BadgeKey, number> = {
    dashboard: inbox?.total ?? 0,
    workOrders: (inbox?.counts.approvals ?? 0) + (inbox?.counts.assignedWorkOrders ?? 0),
    quotations: inbox?.counts.quotationFollowUps ?? 0,
    finance: inbox?.counts.paymentVerifications ?? 0,
    warehouses: (inbox?.counts.warehouseDeliveries ?? 0) + (inbox?.counts.stockAlerts ?? 0),
    vehicles: inbox?.counts.fleetDocumentAlerts ?? 0,
  };
  const primaryPaths = new Set(getMobilePrimaryItems(user)
    .filter((item) => item.path !== APP_ROUTES.rentACar.path).map((item) => item.path));
  const groups = getSidebarGroups(user).map((group) => ({
    ...group,
    items: group.items.filter((item) => !primaryPaths.has(item.path)),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="mobile-more-overlay">
      <button className="mobile-more-backdrop" type="button" aria-label="Cerrar más opciones" tabIndex={-1} onClick={onClose} />
      <section ref={panelRef} id="mobile-more" className="mobile-more-sheet" role="dialog" aria-modal="true" aria-labelledby="mobile-more-title" tabIndex={-1}>
        <div className="mobile-more-handle" aria-hidden="true" />
        <header><div><h2 id="mobile-more-title">Más opciones</h2><p>{user?.nombre}</p></div><button type="button" aria-label="Cerrar secciones" onClick={onClose}><X aria-hidden="true" /></button></header>
        <div className="mobile-more-body">
          <nav className="mobile-more-groups" aria-label="Otras secciones">
            {groups.map((group) => (
              <section key={group.id} className="mobile-more-group" aria-labelledby={`mobile-more-group-${group.id}`}>
                <h3 id={`mobile-more-group-${group.id}`}>{group.heading}</h3>
                <div className="mobile-more-grid">
                  {group.items.map(({ path, label, icon: Icon, badge }) => {
                    const count = badge ? badgeCounts[badge] : 0;
                    const badgeId = `mobile-more-badge-${badge}`;
                    return <NavLink key={path} to={path} end={path === APP_ROUTES.rentACar.path} onClick={onClose} aria-label={label} aria-describedby={count > 0 ? badgeId : undefined} className={({ isActive }) => isActive ? 'active' : undefined}><Icon aria-hidden="true" /><span className="mobile-more-label">{label}</span>{count > 0 && <span id={badgeId} className="mobile-more-badge"><span aria-hidden="true">{count > 99 ? '99+' : count}</span><span className="sr-only">{count} pendientes</span></span>}</NavLink>;
                  })}
                </div>
              </section>
            ))}
          </nav>
          <div className="mobile-more-account" aria-label="Cuenta y aplicación">
            <button type="button" onClick={onProfile}><UserRound aria-hidden="true" /><span>Mi perfil</span></button>
            {user && hasRouteAccess(user, APP_ROUTES.sidebarSettings) && <Link to={APP_ROUTES.sidebarSettings.path} onClick={onClose}><PanelLeft aria-hidden="true" /><span>Mi menú</span></Link>}
            <div className="mobile-more-notifications"><NotificationBell onNavigate={onClose} /><span>Notificaciones</span></div>
            <PwaInstallButton className="mobile-more-install" />
            <PwaUpdateButton onClick={onClose} />
            <button type="button" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut aria-hidden="true" /><span>{logout.isPending ? 'Saliendo…' : 'Cerrar sesión'}</span></button>
          </div>
        </div>
      </section>
    </div>
  );
}
