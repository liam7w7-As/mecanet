import { useMutation } from '@tanstack/react-query';
import { SIDEBAR_GROUP_TITLE_MAX, SIDEBAR_MAX_GROUPS, updateSidebarLayoutSchema } from '@unithor/shared';
import { ArrowDown, ArrowLeft, ArrowUp, Eye, FileText, SquareCheck, GripVertical, LoaderCircle, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import FormDialog from '../../components/common/FormDialog';
import { completeSidebarLayout, getNavigationGroups, getNavigationItemKey } from '../../components/layout/navigation';
import { api } from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { APP_ROUTES, hasRouteAccess } from '../../lib/route-access';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';

import type { UserPublic } from '../../stores/auth.store';
import type { SidebarLayout, UpdateSidebarLayoutInput } from '@unithor/shared';
import type { DragEvent } from 'react';

type DragTarget = { groupId: string; item?: string };

const moveAt = <T,>(items: T[], from: number, to: number): T[] => {
  if (from < 0 || to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

const OrderButtons = ({ label, canMoveUp, canMoveDown, onMove }: {
  label: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (step: number) => void;
}) => (
  <>
    <button type="button" className="sidebar-editor-icon" disabled={!canMoveUp} aria-label={`Subir ${label}`} onClick={() => onMove(-1)}>
      <ArrowUp aria-hidden="true" />
    </button>
    <button type="button" className="sidebar-editor-icon" disabled={!canMoveDown} aria-label={`Bajar ${label}`} onClick={() => onMove(1)}>
      <ArrowDown aria-hidden="true" />
    </button>
  </>
);

const SidebarEditor = ({ user, onClose }: { user: UserPublic; onClose?: () => void }) => {
  const defaults = getNavigationGroups(user);
  const itemsByKey = new Map(defaults.flatMap((group) => group.items).map((item) => [getNavigationItemKey(item), item]));
  const [draft, setDraft] = useState<SidebarLayout | null | undefined>();
  const [dragging, setDragging] = useState<DragTarget | null>(null);
  const [over, setOver] = useState<DragTarget | null>(null);
  const [validationError, setValidationError] = useState('');
  const saved = completeSidebarLayout(defaults, user.sidebarLayout);
  const layout = draft === undefined ? saved : completeSidebarLayout(defaults, draft ?? undefined);
  const hiddenItems = layout.hidden.filter((key) => itemsByKey.has(key));
  const dirty = draft === null ? Boolean(user.sidebarLayout) : draft !== undefined && JSON.stringify(layout) !== JSON.stringify(saved);
  const canEdit = hasUserPermission(user, 'mi_menu', 'update');

  const saveMutation = useMutation({
    mutationFn: async (input: UpdateSidebarLayoutInput) => (
      await api.patch<Pick<UpdateSidebarLayoutInput, 'layout'>>('/settings/sidebar', input)
    ).data,
    onSuccess: ({ layout: savedLayout }) => {
      const { user: current, setUser } = useAuthStore.getState();
      if (current?.id !== user.id) return;
      setUser({ ...current, sidebarLayout: savedLayout ?? undefined });
      setDraft(undefined);
      notifySuccess('Guardaste el orden de tu menú.');
      onClose?.();
    },
  });

  const edit = (next: SidebarLayout | null): void => {
    setValidationError('');
    saveMutation.reset();
    setDraft(next);
  };

  const moveAccess = (key: string, targetId?: string, before?: string): void => {
    if (key === before) return;
    const groups = layout.groups.map((group) => {
      const items = group.items.filter((item) => item !== key);
      if (group.id === targetId) {
        const index = before ? items.indexOf(before) : -1;
        items.splice(index < 0 ? items.length : index, 0, key);
      }
      return { ...group, items };
    });
    const hidden = layout.hidden.filter((item) => item !== key);
    if (!targetId) hidden.push(key);
    edit({ groups, hidden });
  };

  const startDrag = (event: DragEvent, target: DragTarget): void => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', target.item ?? target.groupId);
    setDragging(target);
  };

  const endDrag = (): void => {
    setDragging(null);
    setOver(null);
  };

  const allowDrop = (event: DragEvent, target: DragTarget): void => {
    if (!canEdit || saveMutation.isPending || !dragging || (target.item && !dragging.item)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    if (over?.groupId !== target.groupId || over.item !== target.item) setOver(target);
  };

  const drop = (event: DragEvent, target: DragTarget): void => {
    if (!canEdit || saveMutation.isPending || !dragging || (target.item && !dragging.item)) return;
    event.preventDefault();
    event.stopPropagation();
    if (dragging.item) moveAccess(dragging.item, target.groupId, target.item);
    else {
      const from = layout.groups.findIndex((group) => group.id === dragging.groupId);
      const to = layout.groups.findIndex((group) => group.id === target.groupId);
      edit({ ...layout, groups: moveAt(layout.groups, from, to) });
    }
    endDrag();
  };

  const addBlock = (): void => {
    if (layout.groups.length >= SIDEBAR_MAX_GROUPS) return;
    const id = `bloque-${crypto.randomUUID()}`;
    edit({ ...layout, groups: [...layout.groups, { id, title: 'Nuevo bloque', items: [] }] });
    requestAnimationFrame(() => {
      const input = document.getElementById(`sidebar-${id}`);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
      }
    });
  };

  const removeBlock = (id: string): void => {
    const removed = layout.groups.find((group) => group.id === id);
    if (!removed) return;
    const groups = layout.groups.filter((group) => group.id !== id);
    if (groups.length) {
      groups[0] = { ...groups[0], items: [...groups[0].items, ...removed.items] };
      edit({ ...layout, groups });
    } else {
      edit({ groups, hidden: [...layout.hidden, ...removed.items] });
    }
  };

  const restoreAccess = (key: string): void => {
    if (layout.groups[0]) {
      moveAccess(key, layout.groups[0].id);
      return;
    }
    edit({ groups: [{ id: 'accesos', title: 'Accesos', items: [key] }], hidden: layout.hidden.filter((item) => item !== key) });
  };

  const save = (): void => {
    if (!canEdit || !dirty || saveMutation.isPending) return;
    const parsed = updateSidebarLayoutSchema.safeParse({ accountId: user.id, layout: draft === null ? null : layout });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Revisa los nombres y el orden de tus bloques.');
      return;
    }
    saveMutation.mutate(parsed.data);
  };

  const editor = (
    <>
      {validationError && <p role="alert" className="administration-alert">{validationError}</p>}
      {saveMutation.error && <p role="alert" className="administration-alert">{getApiErrorMessage(saveMutation.error, 'No se pudo guardar tu menú.')}</p>}

      <fieldset className="sidebar-editor" disabled={!canEdit || saveMutation.isPending}>
        <div className="sidebar-editor-toolbar">
          <button className="administration-secondary" type="button" onClick={addBlock} disabled={layout.groups.length >= SIDEBAR_MAX_GROUPS}>
            <Plus aria-hidden="true" />Nuevo bloque
          </button>
          <div>
            {dirty && <button className="administration-secondary" type="button" onClick={() => edit(saved)}>Descartar</button>}
            {(dirty || user.sidebarLayout) && <button className="sidebar-editor-reset" type="button" onClick={() => edit(null)}>
              <RotateCcw aria-hidden="true" />Restaurar menú original
            </button>}
          </div>
        </div>

        <div className="sidebar-editor-grid">
          {layout.groups.map((group, index) => {
            const visibleKeys = group.items.filter((key) => itemsByKey.has(key));
            return (
              <section key={group.id} aria-label={group.title} className="sidebar-editor-block"
                data-drop-target={over?.groupId === group.id && !over.item || undefined}
                onDragOver={(event) => allowDrop(event, { groupId: group.id })}
                onDrop={(event) => drop(event, { groupId: group.id })}>
                <div className="sidebar-editor-block-header">
                  <span className="sidebar-editor-grip" draggable={canEdit} onDragStart={(event) => startDrag(event, { groupId: group.id })} onDragEnd={endDrag}>
                    <GripVertical aria-hidden="true" />
                  </span>
                  <label className="sr-only" htmlFor={`sidebar-${group.id}`}>Nombre del bloque {index + 1}</label>
                  <input id={`sidebar-${group.id}`} value={group.title} maxLength={SIDEBAR_GROUP_TITLE_MAX}
                    onChange={(event) => edit({ ...layout, groups: layout.groups.map((entry) => entry.id === group.id ? { ...entry, title: event.target.value } : entry) })} />
                  <OrderButtons label={`bloque ${group.title}`} canMoveUp={index > 0} canMoveDown={index < layout.groups.length - 1}
                    onMove={(step) => edit({ ...layout, groups: moveAt(layout.groups, index, index + step) })} />
                  <button type="button" className="sidebar-editor-icon" aria-label={`Quitar bloque ${group.title}`}
                    title={layout.groups.length > 1 ? 'Mover al primer bloque y quitar este bloque' : 'Ocultar los accesos y quitar este bloque'}
                    onClick={() => removeBlock(group.id)}><Trash2 aria-hidden="true" /></button>
                </div>

                {visibleKeys.length === 0 && <p className="sidebar-editor-empty">Mueve un acceso a este bloque.</p>}
                <ul className="sidebar-editor-items">
                  {visibleKeys.map((key, itemIndex) => {
                    const item = itemsByKey.get(key)!;
                    const target = { groupId: group.id, item: key };
                    return (
                      <li key={key} className="sidebar-editor-item"
                        data-drop-target={over?.groupId === group.id && over.item === key || undefined}
                        onDragOver={(event) => allowDrop(event, target)}
                        onDrop={(event) => drop(event, target)}>
                        <span className="sidebar-editor-grip" draggable={canEdit} onDragStart={(event) => startDrag(event, target)} onDragEnd={endDrag}>
                          <GripVertical aria-hidden="true" />
                        </span>
                        <button type="button" className="sidebar-editor-item-label" aria-label={`Ocultar ${item.label}`}
                          title={`Ocultar ${item.label}`} onClick={() => moveAccess(key)}>
                          <SquareCheck aria-hidden="true" />{item.label}
                        </button>
                        <div className="sidebar-editor-item-controls">
                          <OrderButtons label={item.label} canMoveUp={itemIndex > 0} canMoveDown={itemIndex < visibleKeys.length - 1}
                            onMove={(step) => {
                              const from = group.items.indexOf(key);
                              const to = group.items.indexOf(visibleKeys[itemIndex + step]);
                              edit({ ...layout, groups: layout.groups.map((entry) => entry.id === group.id
                                ? { ...entry, items: moveAt(entry.items, from, to) } : entry) });
                            }} />
                          {layout.groups.length > 1 && <select aria-label={`Mover ${item.label} a otro bloque`} value=""
                            onChange={(event) => moveAccess(key, event.target.value)}>
                            <option value="" disabled>Mover</option>
                            {layout.groups.filter((entry) => entry.id !== group.id).map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
                          </select>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        {hiddenItems.length > 0 && <section className="sidebar-editor-hidden" aria-labelledby="sidebar-editor-hidden-title">
          <h2 id="sidebar-editor-hidden-title">Accesos ocultos</h2>
          <div>
            {hiddenItems.map((key) => <button key={key} type="button" className="administration-secondary"
              aria-label={`Mostrar ${itemsByKey.get(key)!.label}`} onClick={() => restoreAccess(key)}>
              <Eye aria-hidden="true" />{itemsByKey.get(key)!.label}
            </button>)}
          </div>
        </section>}
      </fieldset>
    </>
  );

  if (onClose) {
    return (
      <FormDialog id="personal-menu-title" title="Mi menú" code="" headerIcon={<FileText aria-hidden="true" />}
        className="settings-dialog-v38 personal-menu-dialog" headerVariant="plain" scrollBody
        dirty={dirty} pending={saveMutation.isPending} onClose={onClose} submitLabel="Guardar cambios"
        hideSubmit={!canEdit} submitDisabled={!canEdit || !dirty} onSubmit={(event) => { event.preventDefault(); save(); }}>
        {editor}
      </FormDialog>
    );
  }

  return (
    <div className="workspace-page workspace-settings administration-page settings-reference-page personal-menu-page">
      <header className="administration-heading sidebar-editor-heading">
        <div>
          {hasRouteAccess(user, APP_ROUTES.settings) && (
            <Link className="sidebar-editor-back" to={APP_ROUTES.settings.path}><ArrowLeft aria-hidden="true" />Configuración</Link>
          )}
          <h1>Mi menú</h1>
        </div>
        {canEdit && <button className="administration-primary" type="button" onClick={save} disabled={!dirty || saveMutation.isPending}>
          {saveMutation.isPending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
          {saveMutation.isPending ? 'Guardando…' : 'Guardar menú'}
        </button>}
      </header>

      {editor}
    </div>
  );
};

export function SidebarSettingsDialog({ onClose }: { onClose: () => void }) {
  const user = useAuthStore((state) => state.user);
  return user && hasRouteAccess(user, APP_ROUTES.sidebarSettings)
    ? <SidebarEditor key={user.id} user={user} onClose={onClose} /> : null;
}

export default function SidebarSettingsPage() {
  const user = useAuthStore((state) => state.user);
  return user ? <SidebarEditor key={user.id} user={user} /> : null;
}
