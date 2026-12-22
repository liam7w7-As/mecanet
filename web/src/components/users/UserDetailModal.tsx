import { Users } from 'lucide-react';
import { createPortal } from 'react-dom';

import { useModalOverlay } from '../../hooks/useModalOverlay';
import { formatDateTime } from '../../lib/formatters';
import { getRoleLabel } from '../../lib/permissions';
import ModalHeader from '../common/ModalHeader';

import type { AdminUser } from '../../hooks/useUsers';

interface Props {
  user: AdminUser;
  canEdit: boolean;
  canManageAccess: boolean;
  onClose: () => void;
  onEdit: () => void;
  onManageAccess: () => void;
}

export default function UserDetailModal({
  user,
  canEdit,
  canManageAccess,
  onClose,
  onEdit,
  onManageAccess,
}: Props) {
  const setPanelNode = useModalOverlay({ isOpen: true, onClose });
  const fields = [
    ['Nombre', user.nombre],
    ['Usuario', `@${user.username}`],
    ['Rol', getRoleLabel(user.role.nombre)],
    ['Correo', user.email],
    ['Estado', user.activo ? 'Activo' : 'Inactivo'],
    ['Disponible para actas de arriendo', user.rentalStaff ? 'Sí' : 'No'],
    ['Creado', formatDateTime(user.createdAt)],
    ['Última actualización', formatDateTime(user.updatedAt)],
  ];

  return createPortal(
    <div className="reference-modal-overlay administration-modal-overlay users-reference-detail-overlay">
      <button
        type="button"
        className="administration-backdrop"
        tabIndex={-1}
        onClick={onClose}
        aria-label="Cerrar detalle de usuario"
      />
      <section
        ref={setPanelNode}
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-detail-name"
        tabIndex={-1}
        className="reference-dialog user-dialog-v38 user-detail-v38"
      >
        <ModalHeader
          id="user-detail-title"
          title={
            <>
              Usuario · <span id="user-detail-name">{user.nombre}</span>
            </>
          }
          badge={<Users aria-hidden="true" />}
          onClose={onClose}
        />
        <div className="user-detail-content">
          <dl>
            {fields.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <small>Cuenta #{user.id}</small>
        </div>
        <footer className="user-detail-actions">
          {canEdit && (
            <button type="button" aria-label="Editar usuario" onClick={onEdit}>
              Editar
            </button>
          )}
          {canManageAccess && user.role.nombre === 'vendedor' && (
            <button
              type="button"
              onClick={onManageAccess}
              disabled={!user.activo}
              title={user.activo ? undefined : 'Activa la cuenta para configurar su acceso'}
            >
              Accesos OT/COT
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cerrar
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
