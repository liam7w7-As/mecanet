import { MODULES, updateRolePermissionsSchema } from '@unithor/shared';
import { AlertCircle, CheckCheck, LoaderCircle, ShieldCheck, UsersRound, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { useModalOverlay } from '../../hooks/useModalOverlay';
import { usePermissions, useRolePermissions, useUpdateRolePermissionsMutation } from '../../hooks/useUsers';
import { getApiErrorMessage } from '../../lib/api-error';
import { ACTION_LABELS, getRoleLabel, MODULE_LABELS } from '../../lib/permissions';
import ListExportButtons from '../common/ListExportButtons';

import type { RoleOption } from '../../hooks/useUsers';

interface RolePermissionsPanelProps { roles: RoleOption[]; canUpdate: boolean; open: boolean; onClose: () => void }

export const RolePermissionsPanel = ({ roles, canUpdate, open, onClose }: RolePermissionsPanelProps) => {
  const initialRole = roles.find((role) => role.nombre === 'admin') ?? roles[0];
  const [roleId, setRoleId] = useState<number | null>(initialRole?.id ?? null);
  const [draft, setDraft] = useState<Set<number> | null>(null);
  const [requestedRole, setRequestedRole] = useState<RoleOption | null>(null);
  const permissionsQuery = usePermissions();
  const assignedQuery = useRolePermissions(roleId);
  const updateMutation = useUpdateRolePermissionsMutation();
  const assignedIds = useMemo(() => new Set(assignedQuery.data?.map((permission) => permission.id) ?? []), [assignedQuery.data]);
  const selectedIds = draft ?? assignedIds;
  const dirty = draft !== null && (draft.size !== assignedIds.size || [...draft].some((id) => !assignedIds.has(id)));
  const selectedRole = roles.find((role) => role.id === roleId) ?? null;
  const isProtectedRole = selectedRole?.nombre === 'desarrollador' || selectedRole?.nombre === 'admin';
  const loading = permissionsQuery.isPending || assignedQuery.isPending;
  const loadError = permissionsQuery.error ?? assignedQuery.error;
  const locked = isProtectedRole || !canUpdate || updateMutation.isPending || loading || Boolean(loadError);
  const displayedIds = isProtectedRole ? new Set(permissionsQuery.data?.map((permission) => permission.id) ?? []) : selectedIds;
  const totalAvailable = permissionsQuery.data?.length ?? 0;
  const groupedPermissions = MODULES.map((module) => [module, permissionsQuery.data?.filter((permission) => permission.modulo === module) ?? []] as const)
    .filter(([, permissions]) => permissions.length > 0);

  useEffect(() => {
    if (!dirty && !updateMutation.isPending) return undefined;
    const warn = (event: BeforeUnloadEvent): void => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, updateMutation.isPending]);

  const selectRole = (role: RoleOption): void => {
    updateMutation.reset(); setDraft(null); setRoleId(role.id); setRequestedRole(null);
  };
  const requestRole = (role: RoleOption): void => {
    if (updateMutation.isPending || role.id === roleId) return;
    if (dirty) setRequestedRole(role); else selectRole(role);
  };
  const togglePermission = (permissionId: number): void => {
    if (locked) return;
    updateMutation.reset();
    const next = new Set(selectedIds);
    if (next.has(permissionId)) next.delete(permissionId); else next.add(permissionId);
    setDraft(next);
  };
  const toggleModule = (ids: number[]): void => {
    if (locked) return;
    updateMutation.reset();
    const next = new Set(selectedIds);
    const allSelected = ids.every((id) => selectedIds.has(id));
    ids.forEach((id) => { if (allSelected) next.delete(id); else next.add(id); });
    setDraft(next);
  };
  const save = (): void => {
    if (locked || !dirty) return;
    const parsed = updateRolePermissionsSchema.safeParse({ roleId, permissionIds: [...selectedIds].sort((a, b) => a - b) });
    if (parsed.success) updateMutation.mutate(parsed.data, { onSuccess: () => setDraft(null) });
  };

  const close = () => { setRequestedRole(null); onClose(); };
  const overlay = useModalOverlay({ isOpen: open, onClose: close, isPending: updateMutation.isPending });
  // Preserve the draft and selected role when returning to the directory.
  if (!open) return null;
  return createPortal(<div className="reception-edit-overlay reference-modal-overlay users-matrix-overlay">
    <button type="button" className="reception-edit-backdrop" tabIndex={-1} aria-label="Volver a cuentas"
      disabled={updateMutation.isPending} onClick={close} />
    <div className="workspace-page workspace-users users-reference-page users-matrix-container">
      <section ref={overlay} role="dialog" aria-modal="true" className="users-editor" tabIndex={-1}
        aria-labelledby="permission-matrix-title" aria-busy={updateMutation.isPending}>
        <button type="button" className="users-matrix-close" aria-label="Cerrar permisos" onClick={close}
          disabled={updateMutation.isPending}><X aria-hidden="true" /></button>
        <div className="administration-permissions users-reference-permissions">
          <header className="administration-panel-heading"><UsersRound aria-hidden="true" /><h2 id="permission-matrix-title">Matriz dinámica de permisos</h2></header>
          <div className="administration-permission-content">
            <div className="administration-role-tabs" role="tablist" aria-label="Seleccionar rol">{roles.map((role) => (
              <button key={role.id} type="button" role="tab" aria-selected={role.id === roleId}
                aria-controls="users-role-permissions" id={`users-role-${role.id}`}
                disabled={updateMutation.isPending} onClick={() => requestRole(role)}>{getRoleLabel(role.nombre)}</button>
            ))}</div>
            {requestedRole && <div className="administration-leave-prompt" role="alertdialog" aria-label="Cambiar de rol sin guardar">
              <p>Hay cambios sin guardar en {selectedRole && getRoleLabel(selectedRole.nombre)}. ¿Descartarlos para abrir {getRoleLabel(requestedRole.nombre)}?</p>
              <div><button type="button" onClick={() => setRequestedRole(null)}>Seguir editando</button><button type="button" onClick={() => selectRole(requestedRole)}>Descartar cambios</button></div>
            </div>}
            {(loadError || updateMutation.error) && <div className="administration-alert" role="alert"><AlertCircle aria-hidden="true" />
              {getApiErrorMessage(loadError ?? updateMutation.error)}{loadError && <button type="button" onClick={() => { void permissionsQuery.refetch(); void assignedQuery.refetch(); }}>Reintentar</button>}
            </div>}
            {isProtectedRole ? <p className="administration-notice"><ShieldCheck aria-hidden="true" />El rol {selectedRole?.nombre} conserva acceso irrestricto a todos los módulos y no puede ser restringido.</p> :
              <div className="administration-role-summary"><strong>{selectedRole && getRoleLabel(selectedRole.nombre)}</strong><p>{selectedRole?.descripcion}</p>
                {selectedRole?.nombre === 'mecanico' && <p>El mecánico solo accede a las OT que tiene asignadas.</p>}
                {selectedRole?.nombre === 'vendedor' && <p>Clientes y vehículos compartidos; OT, cotizaciones y pagos propios.</p>}
                {!canUpdate && <p>Acceso de solo lectura a esta matriz.</p>}
              </div>}
            <div id="users-role-permissions" role="tabpanel" aria-labelledby={roleId === null ? undefined : `users-role-${roleId}`} aria-busy={loading}>
              <div className="users-permissions-tools">
                {!loading && !loadError && <p className="administration-permission-count">{displayedIds.size} de {totalAvailable} activos</p>}
                <ListExportButtons target="role-permissions" filters={{ roleId: roleId ?? undefined }}
                  disabled={loading || Boolean(loadError) || roleId === null || updateMutation.isPending} />
              </div>
              {loading ? <div className="administration-empty" role="status"><LoaderCircle className="animate-spin" aria-hidden="true" /><p>Cargando permisos del rol…</p></div> : !loadError &&
                <div className="administration-module-grid">{groupedPermissions.map(([module, permissions]) => {
                  const allChecked = permissions.every((permission) => displayedIds.has(permission.id));
                  const readPermission = permissions.find((permission) => permission.accion === 'read');
                  const readMissing = Boolean(readPermission && !displayedIds.has(readPermission.id)
                    && permissions.some((permission) => displayedIds.has(permission.id)));
                  return <section key={module} className="administration-module" aria-label={`Permisos de ${MODULE_LABELS[module]}`}>
                    <header><h3>{MODULE_LABELS[module]}</h3>
                      {!isProtectedRole && canUpdate && <button type="button" disabled={locked} onClick={() => toggleModule(permissions.map((permission) => permission.id))}
                        aria-pressed={allChecked}
                        aria-label={`${allChecked ? 'Desmarcar' : 'Marcar'} todos los permisos de ${MODULE_LABELS[module]}`}><CheckCheck aria-hidden="true" />{allChecked ? 'Desmarcar todo' : 'Marcar todo'}</button>}
                    </header>
                    <div>{permissions.map((permission) => <label key={permission.id}>
                      <input type="checkbox" checked={displayedIds.has(permission.id)} disabled={locked}
                        onChange={() => togglePermission(permission.id)} aria-label={ACTION_LABELS[permission.accion]} />{ACTION_LABELS[permission.accion]}
                    </label>)}</div>
                    {readMissing && <p className="mt-2 text-xs text-brand-muted">Activa Lectura para acceder al listado de este módulo.</p>}
                  </section>;
                })}</div>}
            </div>
          </div>
          <footer className="administration-permission-footer"><div role="status">
            {updateMutation.isPending ? 'Guardando permisos…' : updateMutation.isSuccess ? 'Permisos actualizados correctamente' : dirty ? 'Hay cambios sin guardar' : `${displayedIds.size} ${displayedIds.size === 1 ? 'permiso seleccionado' : 'permisos seleccionados'}`}
            {dirty && selectedIds.size === 0 && <p>Debe asignar al menos un permiso.</p>}
          </div>{canUpdate && !isProtectedRole && <div>
            <button type="button" className="administration-secondary" disabled={!dirty || updateMutation.isPending}
              onClick={() => { setDraft(null); updateMutation.reset(); }}>Descartar</button>
            <button type="button" className="administration-primary" disabled={locked || !dirty || selectedIds.size === 0} onClick={save}>
              {updateMutation.isPending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}Guardar permisos
            </button></div>}
          </footer>
        </div>
      </section>
    </div>
  </div>, document.body);
};

export default RolePermissionsPanel;
