import { AxiosHeaders } from 'axios';
import { afterEach, describe, expect, it } from 'vitest';

import { actBooking, actDetail } from '../../components/rentals/__tests__/rental-act-fixtures';
import { api } from '../../lib/api';
import {
  confirmRentalAct, deleteRentalActPhoto, fetchRentalAct, rentalActKey, rentalActPdfUrl, rentalActPhotoUrl,
  rentalActSignatureUrl, saveRentalAct, saveRentalActSignature, uploadRentalActPhoto,
} from '../useRentalActs';

import type { InternalAxiosRequestConfig } from 'axios';

const originalAdapter = api.defaults.adapter;
afterEach(() => { api.defaults.adapter = originalAdapter; document.cookie = 'csrf_token=; Max-Age=0; path=/'; });

describe('API de actas · cliente autenticado', () => {
  it('envía JSON, File y revisión del acta con cookies y CSRF, sin sustituir el cliente existente', async () => {
    const requests: InternalAxiosRequestConfig[] = [];
    api.defaults.adapter = async (config) => {
      requests.push(config);
      return { data: config.url?.endsWith('/confirm') ? actBooking() : actDetail(), status: 200, statusText: 'OK', headers: new AxiosHeaders(), config };
    };
    document.cookie = 'csrf_token=token%20acta; path=/';
    const detail = actDetail();
    const signal = new AbortController().signal;
    await fetchRentalAct(14, 'entrega', signal);
    await saveRentalAct(14, 'entrega', { revision: 3, campos: detail.campos, expectedPhotoSlots: [1, 4] });
    const file = new File(['foto'], 'captura.webp', { type: 'image/webp' });
    await uploadRentalActPhoto(14, 'entrega', 4, 8, file);
    await deleteRentalActPhoto(14, 'entrega', 1, 9);
    const signature = { revision: 10, firma: 'data:image/png;base64,AAAA', nombre: 'Cliente' };
    await saveRentalActSignature(14, 'entrega', signature);
    await confirmRentalAct(14, 'entrega', 11);
    expect(requests.map((request) => [request.method, request.url])).toEqual([
      ['get', '/rent-a-car/reservations/14/acts/entrega'], ['put', '/rent-a-car/reservations/14/acts/entrega'],
      ['put', '/rent-a-car/reservations/14/acts/entrega/photos/4'], ['delete', '/rent-a-car/reservations/14/acts/entrega/photos/1'],
      ['post', '/rent-a-car/reservations/14/acts/entrega/signature'], ['post', '/rent-a-car/reservations/14/acts/entrega/confirm'],
    ]);
    expect(requests[0].signal).toBe(signal);
    expect(JSON.parse(String(requests[1].data))).toEqual({ revision: 3, campos: detail.campos, expectedPhotoSlots: [1, 4] });
    const form: unknown = requests[2].data;
    expect(form).toBeInstanceOf(FormData);
    if (!(form instanceof FormData)) throw new Error('Falta multipart');
    expect(form.get('file')).toBe(file);
    expect(form.get('revision')).toBe('8');
    expect(JSON.parse(String(requests[3].data))).toEqual({ revision: 9 });
    expect(JSON.parse(String(requests[4].data))).toEqual(signature);
    expect(JSON.parse(String(requests[5].data))).toEqual({ revision: 11 });
    for (const request of requests) {
      expect(request.baseURL).toBe('/api'); expect(request.withCredentials).toBe(true);
      if (request.method !== 'get') expect(request.headers.get('X-CSRF-Token')).toBe('token acta');
    }
  });

  it('usa únicamente fotos de API protegida y separa las claves por etapa', () => {
    const photo = { slot: 2, revision: 7, url: 'https://external.invalid/foto.jpg' };
    expect(rentalActPhotoUrl(14, 'devolucion', photo)).toBe('/api/rent-a-car/reservations/14/acts/devolucion/photos/2?revision=7');
    expect(rentalActPhotoUrl(14, 'entrega', { ...photo, url: 'javascript:alert(1)' })).toMatch(/^\/api\/rent-a-car\//);
    expect(rentalActPhotoUrl(14, 'entrega', { ...photo, url: '/api/rent-a-car/reservations/14/acts/entrega/photos/2?v=3' })).toContain('?v=3&revision=7');
    expect(rentalActPdfUrl(14, 'devolucion')).toBe('/api/rent-a-car/reservations/14/acts/devolucion/pdf');
    expect(rentalActKey(14, 'entrega')).not.toEqual(rentalActKey(14, 'devolucion'));
    expect(rentalActSignatureUrl(14, 'entrega', 'a&b')).toBe('/api/rent-a-car/reservations/14/acts/entrega/signature?sha256=a%26b');
  });
});
