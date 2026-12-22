import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createRentalQuotationClientSchema } from '@unithor/shared';
import { UserRound } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import { api } from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import FormDialog from '../common/FormDialog';

import type { RentalQuotationClient } from '@unithor/shared';

export const rentalQuotationClientsKey = ['rent-a-car', 'quotation-clients'] as const;
export const rentalQuotationClientsPath = '/rent-a-car/quotations/clients';

export default function RentalQuotationClientDialog({ initial, onClose, onCreated, className }: {
  className?: string;
  initial: Omit<RentalQuotationClient, 'id'>;
  onClose: () => void;
  onCreated: (client: RentalQuotationClient) => void;
}) {
  const [draft, setDraft] = useState({ ...initial, rut: initial.rut ?? '' });
  const [validation, setValidation] = useState('');
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: async (input: ReturnType<typeof createRentalQuotationClientSchema.parse>) =>
      (await api.post<RentalQuotationClient>(rentalQuotationClientsPath, input)).data,
    onSuccess: (client) => {
      void queryClient.invalidateQueries({ queryKey: rentalQuotationClientsKey });
      onCreated(client);
    },
  });
  return <FormDialog id="rent-a-car-new-client" title="Nuevo cliente" code="Rent a Car" headerVariant="brand"
    className={className ?? 'rental-dialog rac-quote-dialog rac-quote-client'} headerIcon={<UserRound aria-hidden="true" />}
    dirty={draft.nombre !== initial.nombre || draft.rut !== (initial.rut ?? '') || draft.email !== initial.email || draft.telefono !== initial.telefono}
    pending={save.isPending} onClose={onClose} submitLabel="Guardar cliente" scrollBody onSubmit={(event) => {
      event.preventDefault(); event.stopPropagation();
      if (save.isPending) return;
      const parsed = createRentalQuotationClientSchema.safeParse(draft);
      if (parsed.success) { setValidation(''); save.mutate(parsed.data); }
      else setValidation(parsed.error.issues[0]?.message ?? 'Revisa los datos.');
    }}>
    <div className="grid gap-3 sm:grid-cols-2">
      {([['nombre', 'Nombre completo', 'text', 180], ['rut', 'RUT', 'text', 20],
        ['email', 'Correo', 'email', 180], ['telefono', 'Teléfono', 'tel', 30]] as const).map(([key, title, type, maxLength]) =>
        <label key={key} className="grid gap-1 text-sm font-semibold">{title}
          <input className={rentalInput} autoFocus={key === 'nombre'} type={type} maxLength={maxLength}
            required={key === 'nombre' || key === 'email'} value={draft[key]} onChange={(event) =>
              setDraft((current) => ({ ...current, [key]: event.target.value }))} />
        </label>)}
      {(validation || save.isError) && <p role="alert" className="rental-quote-error sm:col-span-2">
        {validation || getApiErrorMessage(save.error, 'No se pudo guardar el cliente.')}
      </p>}
    </div>
  </FormDialog>;
}
