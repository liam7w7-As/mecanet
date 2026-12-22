import { AtSign, Check, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';

import { useModalOverlay } from '../../hooks/useModalOverlay';
import {
  ACTION_LABELS,
  getRoleLabel,
  getUserPermissionEntries,
  MODULE_LABELS,
} from '../../lib/permissions';
import {
  getCustomAvatar,
  MODERNIZE_AVATARS,
  setCustomAvatar,
} from '../../lib/user-avatar';
import ModalHeader from '../common/ModalHeader';
import UserAvatar from '../common/UserAvatar';

import type { UserPublic } from '../../stores/auth.store';

interface UserProfileModalProps {
  user: UserPublic;
  onClose: () => void;
}

export { getRoleLabel } from '../../lib/permissions';

export const getInitials = (name: string): string =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

export const UserProfileModal = ({ user, onClose }: UserProfileModalProps) => {
  const permissions = getUserPermissionEntries(user);
  const setPanelNode = useModalOverlay({ isOpen: true, onClose });

  const [activeTab, setActiveTab] = useState<'info' | 'avatars' | 'permissions'>('info');
  const [selectedAvatar, setSelectedAvatarState] = useState<string>(() => {
    return getCustomAvatar(user.id) ?? '';
  });

  const handleSelectAvatar = (avatarFile: string) => {
    setSelectedAvatarState(avatarFile);
    setCustomAvatar(avatarFile, user.id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-4 py-4 sm:items-center sm:py-6"
      role="presentation"
    >
      <button
        type="button"
        className="fixed inset-0 bg-[#18273c55] backdrop-blur-sm transition-opacity"
        aria-label="Cerrar perfil"
        onClick={onClose}
      />

      <motion.section
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        className="profile-dialog relative flex max-h-[92dvh] w-full max-w-[560px] flex-col overflow-hidden bg-white"
        role="dialog"
        ref={setPanelNode}
        aria-modal="true"
        aria-labelledby="profile-title"
      >
        <ModalHeader
          id="profile-title"
          title={user.nombre}
          description={getRoleLabel(user.role)}
          badge={<UserAvatar user={user} size="md" />}
          variant="brand"
          closeLabel="Cerrar perfil"
          onClose={onClose}
        />
        <div className="profile-tabs" role="group" aria-label="Perfil">
          <button type="button" aria-pressed={activeTab === 'info'} onClick={() => setActiveTab('info')}>Cuenta</button>
          <button type="button" aria-pressed={activeTab === 'avatars'} onClick={() => setActiveTab('avatars')}>Avatar</button>
          <button type="button" aria-pressed={activeTab === 'permissions'} onClick={() => setActiveTab('permissions')}>Permisos ({permissions.length})</button>
        </div>

        {/* Contenido según Pestaña */}
        <div className="profile-body min-h-0 flex-1 overflow-y-auto">
          {activeTab === 'info' && (
            <dl className="profile-details">
              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 py-3 text-sm">
                <dt className="flex items-center gap-2 text-xs font-medium uppercase text-brand-muted">
                  <UserRound className="h-4 w-4" aria-hidden="true" /> ID Usuario
                </dt>
                <dd className="font-semibold text-brand-ink">#{user.id}</dd>
              </div>

              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 py-3 text-sm">
                <dt className="flex items-center gap-2 text-xs font-medium uppercase text-brand-muted">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Rol
                </dt>
                <dd className="font-semibold text-brand-ink">{getRoleLabel(user.role)}</dd>
              </div>

              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 py-3 text-sm">
                <dt className="text-xs font-medium uppercase text-brand-muted">Nombre</dt>
                <dd className="font-semibold text-brand-ink">{user.nombre}</dd>
              </div>

              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 py-3 text-sm">
                <dt className="flex items-center gap-2 text-xs font-medium uppercase text-brand-muted">
                  <AtSign className="h-4 w-4" aria-hidden="true" /> Usuario
                </dt>
                <dd className="font-semibold text-brand-ink">{user.username ?? 'Sin asignar'}</dd>
              </div>

              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 py-3 text-sm">
                <dt className="flex items-center gap-2 text-xs font-medium uppercase text-brand-muted">
                  <Mail className="h-4 w-4" aria-hidden="true" /> Correo
                </dt>
                <dd className="break-all font-semibold text-brand-ink">{user.email}</dd>
              </div>
            </dl>
          )}

          {activeTab === 'avatars' && (
            <div>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {MODERNIZE_AVATARS.map((avatarFile, index) => {
                  const isCurrent =
                    selectedAvatar === avatarFile ||
                    (!selectedAvatar && index === (Math.abs(user.id) % MODERNIZE_AVATARS.length));

                  return (
                    <button
                      key={avatarFile}
                      type="button"
                      onClick={() => handleSelectAvatar(avatarFile)}
                      className={`group relative flex flex-col items-center rounded-xl p-2 transition ${
                        isCurrent
                          ? 'bg-brand-pale ring-2 ring-brand-primary'
                          : 'hover:bg-brand-pale/50'
                      }`}
                      title={`Avatar #${index + 1}`}
                    >
                      <div className="relative aspect-square w-full max-w-16 overflow-hidden rounded-full transition group-hover:scale-105">
                        <img
                          src={`/assets/images/users/${avatarFile}`}
                          alt={`Avatar ${index + 1}`}
                          className="h-full w-full object-cover"
                        />
                        {isCurrent && (
                          <div className="absolute inset-0 flex items-center justify-center bg-brand-primary/40 text-white backdrop-blur-[1px]">
                            <Check className="h-6 w-6 stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <span className="mt-1.5 text-[11px] font-medium text-brand-ink">
                        Avatar {index + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'permissions' && (
            <div>
              <h3 className="text-sm font-semibold text-brand-ink">
                Permisos de {getRoleLabel(user.role)}
              </h3>


              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {permissions.map(([module, actions]) => (
                  <div
                    key={module}
                    className="rounded-xl bg-slate-50 p-3"
                  >
                    <p className="text-xs font-bold uppercase tracking-wider text-brand-primary">
                      {MODULE_LABELS[module] ?? module}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {actions.map((action) => (
                        <span
                          key={action}
                          className="status-chip gray text-[11px]"
                        >
                          {ACTION_LABELS[action] ?? action}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="profile-actions">
          <button
            type="button"
            className="profile-dismiss"
            onClick={onClose}
          >
            Cerrar
          </button>
        </div>
      </motion.section>
    </div>
  );
};

export default UserProfileModal;
