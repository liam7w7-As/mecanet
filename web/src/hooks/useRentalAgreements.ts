import { useQuery } from '@tanstack/react-query';

import { api } from '../lib/api';
import { normalizeBlobApiError } from '../lib/api-error';

export const agreementsPath = '/rent-a-car/agreements';
export const agreementsKey = ['rent-a-car', 'agreements'] as const;

export type AgreementStage = 'finanzas' | 'admin';
export type AgreementDecision = 'aprobar' | 'rechazar';
export type AgreementState = 'pendiente_finanzas' | 'pendiente_admin' | 'aprobado' | 'rechazado' | 'revocado';

export interface AgreementCompany {
  clientId: number;
  nombre: string;
  rut: string | null;
  email?: string | null;
  telefono?: string | null;
  direccion?: string | null;
}

export interface AgreementSummary extends AgreementCompany {
  estado: AgreementState;
}

export interface AgreementDocument {
  id: number;
  nombre: string;
}

export interface AgreementDetail extends AgreementSummary {
  decisiones: Array<{
    etapa: AgreementStage; decision: AgreementDecision | 'revocar'; motivo: string | null; createdAt: string; actorId: number;
  }>;
  documentos: AgreementDocument[];
}

export interface AgreementInvoice {
  folio: string;
  fecha: string | null;
  archivoUrl: string | null;
}

export const agreementPaymentMethods = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
} as const;

export interface AgreementPayment {
  id: number;
  monto: number;
  fecha: string;
  metodo: keyof typeof agreementPaymentMethods;
  referencia: string | null;
  comprobanteUrl: string;
}

export interface AgreementBillingPeriod {
  id: number;
  reservationId: number;
  desde: string;
  hasta: string;
  facturarAt: string;
  entregadoAt: string | null;
  monto: number;
  pagado: number;
  saldo: number;
  estado: 'anulado' | 'pagado' | 'parcial' | 'facturado' | 'pendiente';
  factura?: AgreementInvoice;
  pagos: AgreementPayment[];
}

const companyPath = (clientId: number) => `${agreementsPath}/${clientId}`;
const billingPath = (clientId: number) => `${companyPath(clientId)}/billing`;
const periodPath = (clientId: number, periodId: number) => `${billingPath(clientId)}/${periodId}`;

export const useRentalAgreements = () => useQuery({
  queryKey: agreementsKey,
  queryFn: async ({ signal }) =>
    (await api.get<{ items: AgreementSummary[] }>(agreementsPath, { signal })).data.items,
});

export const useRentalAgreementCompanies = (q: string) => useQuery({
  queryKey: [...agreementsKey, 'clients', q],
  queryFn: async ({ signal }) =>
    (await api.get<{ items: AgreementCompany[] }>(`${agreementsPath}/clients`, { params: { q }, signal })).data.items,
  enabled: q.length > 0,
});

export const useRentalAgreement = (clientId: number) => useQuery({
  queryKey: [...agreementsKey, clientId],
  queryFn: async ({ signal }) => (await api.get<AgreementDetail>(companyPath(clientId), { signal })).data,
});

export const useRentalAgreementBilling = (clientId: number) => useQuery({
  queryKey: [...agreementsKey, clientId, 'billing'],
  queryFn: async ({ signal }) =>
    (await api.get<{ items: AgreementBillingPeriod[] }>(billingPath(clientId), { signal })).data.items,
});

export const addRentalAgreement = async (company: { nombre: string; rut: string; email: string; telefono: string; direccion: string }) =>
  (await api.post<AgreementSummary>(agreementsPath, company)).data;

export const decideRentalAgreement = async (clientId: number, etapa: AgreementStage, decision: AgreementDecision, motivo: string) => {
  await api.post(`${companyPath(clientId)}/decisions`, { etapa, decision, motivo });
};

const postAttachment = async (path: string, fields: Record<string, string>, file?: File) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  if (file) body.append('file', file);
  await api.post(path, body);
};

export const uploadRentalAgreementDocument = (clientId: number, nombre: string, file: File) =>
  postAttachment(`${companyPath(clientId)}/documents`, { nombre }, file);

export const registerRentalAgreementInvoice = (clientId: number, periodId: number, folio: string, fecha: string, file?: File) =>
  postAttachment(`${periodPath(clientId, periodId)}/invoice`, { folio, fecha }, file);

export const registerRentalAgreementPayment = (clientId: number, periodId: number, fields: {
  requestId: string; monto: string; fecha: string; metodo: string; referencia: string;
}, file: File) => postAttachment(`${periodPath(clientId, periodId)}/payments`, fields, file);

export const rentalAgreementDocumentPath = (clientId: number, documentId: number) =>
  `${companyPath(clientId)}/documents/${documentId}`;
export const downloadRentalAgreementFile = async (path: string, filename: string) => {
  try {
    const { data, headers } = await api.get<Blob>(path.replace(/^\/api\//, '/'), { responseType: 'blob' });
    const disposition = String(headers['content-disposition'] ?? '');
    const original = /filename="([^"]+)"/i.exec(disposition)?.[1];
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = original ?? filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    throw await normalizeBlobApiError(error);
  }
};
