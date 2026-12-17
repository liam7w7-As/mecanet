import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { withRentalTax } from '@unithor/shared';
import { PDFDocument, PDFPage } from 'pdf-lib';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { phase2ContractFields, phase2Detail } from './rental-phase2.fixtures.js';
import { buildRentalActPdf, MAX_RENTAL_ACT_PDF_BYTES } from '../rental-act-pdf.service.js';
import { buildRentalContractPdf } from '../rental-contract-pdf.service.js';
import { hashRentalSignedSnapshot } from '../rental-signature.service.js';

import type { RentalActPdfDetail, RentalActPdfSnapshot } from '../rental-pdf-snapshot.js';
import type { RentalContractDetail, RentalContractSignedSnapshot, RentalReservation } from '@unithor/shared';

const db = vi.hoisted(() => ({
  contract: vi.fn(), act: vi.fn(), booking: vi.fn(), getAct: vi.fn(), actSnapshot: vi.fn(), photo: vi.fn(),
  readFile: vi.fn(), configuration: vi.fn(), vehicle: vi.fn(),
}));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contract } }));
vi.mock('../../models/RentalAct.js', () => ({ RentalAct: { findOne: db.act } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: db.booking } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicle } }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: db.readFile }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: db.configuration }));
vi.mock('../rental-act.service.js', () => ({
  getRentalAct: db.getAct, getRentalActSnapshot: db.actSnapshot, readRentalActPhoto: db.photo,
}));
vi.mock('../reports/report-branding.js', () => ({ getReportBranding: async () => ({
  companyName: 'Unithor QA', legalName: 'Unithor QA', rut: '12345', contact: 'qa@example.com', address: 'Central', logoPng: null,
}) }));

const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
const drawImage = vi.spyOn(PDFPage.prototype, 'drawImage');
const embedPng = vi.spyOn(PDFDocument.prototype, 'embedPng');
const signedAt = '2027-01-09T15:20:00.000Z';
const contractKey = 'rental-contracts/73/signatures/private-original.png';
const actKey = 'rental-acts/73/entrega/signatures/private-original.png';
let signature: Buffer;
let signatureHash: string;
let contract: RentalContractDetail;
let frozen: RentalContractSignedSnapshot;
let act: RentalActPdfDetail;
let contractRow: {
  signedSnapshot: unknown; signedAt: Date | null; signatureStorageKey: string | null; signatureSha256: string | null;
  revision: number; tipo: 'normal';
};
let actRow: { signedAt: Date | null; signerName: string; signatureStorageKey: string | null; signatureSha256: string | null; revision: number };

const text = () => drawText.mock.calls.map(([value]) => value).join(' ').replace(/\s+/g, ' ');
const reservation = (): RentalReservation => ({
  id: 73, codigo: 'RAC-27-73', fleetVehicleId: 7, estado: 'activo', detalle: phase2Detail(),
  retiroAt: '2027-01-10T12:00:00.000Z', devolucionAt: '2027-01-13T12:00:00.000Z',
  entregadoAt: null, devueltoAt: null, cierreDevolucion: null, deposito: null, depositoConfirmadoAt: null,
  depositoRechazado: null, createdAt: '2027-01-08T12:00:00.000Z',
});

const signedContract = () => {
  db.contract.mockResolvedValue(contractRow);
  contract.estado = 'activo';
  contract.signedSnapshot = structuredClone(frozen);
  contract.firma = {
    signedAt, nombre: 'Nombre mutable en DTO', sha256: signatureHash,
    documentHash: 'd'.repeat(64), url: 'https://invalid.example/signature-must-never-be-fetched.png',
  };
};
const signedAct = () => {
  db.act.mockResolvedValue(actRow);
  act.firma = { signedAt, nombre: 'Nombre mutable en DTO', sha256: signatureHash, url: 'https://invalid.example/private.png' };
};

const preview = async (name: string, content: Buffer) => {
  const directory = process.env.RENTAL_SIGNED_PDF_PREVIEW_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.pdf`), content);
};

beforeEach(async () => {
  vi.clearAllMocks();
  signature = await sharp(Buffer.from('<svg width="640" height="160" xmlns="http://www.w3.org/2000/svg"><path d="M25 120 Q65 25 100 92 T195 75 Q210 120 170 130 L255 65 Q270 130 305 90 T415 90 L580 70" stroke="#19344e" fill="none" stroke-width="4"/></svg>')).png().toBuffer();
  signatureHash = createHash('sha256').update(signature).digest('hex');
  const campos = {
    ...phase2ContractFields(), nombre: 'Cliente original firmado', montoGarantia: 350000,
    ultimosCuatro: '4242', titularTarjeta: 'Titular original', marcaTarjeta: 'VISA', bancoTarjeta: 'Banco original',
    autorizacion: 'AUTH-77', condiciones: 'Condiciones originales pactadas. FIN TERMINOS ORIGINALES',
  };
  contract = {
    reserva: reservation(), campos, revision: 4, updatedAt: null, documentos: [], maxFileSizeMb: 8,
    estado: 'borrador', tipo: 'normal', firma: null, signedSnapshot: null,
  };
  frozen = structuredClone({ reserva: contract.reserva, campos });
  const snapshot: RentalActPdfSnapshot = {
    codigo: contract.reserva.codigo, patente: frozen.reserva.detalle.patente, vehiculo: frozen.reserva.detalle.vehiculo,
    cliente: campos.nombre, rut: campos.rut, email: campos.email, telefono: campos.telefono,
    retiroAt: frozen.reserva.retiroAt, devolucionAt: frozen.reserva.devolucionAt,
    precioDiario: 40000, total: 129000, recargo: 0, totalFinal: 129000, detalle: structuredClone(frozen.reserva.detalle),
  };
  act = {
    reservationId: 73, stage: 'entrega', revision: 3, estado: 'confirmada', snapshot,
    campos: {
      fecha: frozen.reserva.retiroAt, kilometraje: 1000, combustible: 'Lleno', estadoGeneral: 'Sin daños',
      observaciones: '', entregadoPor: 'Operador original', recibidoPor: 'Cliente original firmado', extras: [],
    },
    expectedPhotoSlots: [], fotos: [], confirmedAt: frozen.reserva.retiroAt, confirmedBy: 5, maxPhotos: 9, maxFileSizeMb: 8,
  };
  contractRow = { signedSnapshot: frozen, signedAt: new Date(signedAt), signatureStorageKey: contractKey, signatureSha256: signatureHash, revision: 5, tipo: 'normal' };
  actRow = { signedAt: new Date(signedAt), signerName: 'Receptor original del acta', signatureStorageKey: actKey, signatureSha256: signatureHash, revision: act.revision };
  db.contract.mockResolvedValue(null); db.act.mockResolvedValue(null); db.getAct.mockResolvedValue(act);
  db.booking.mockResolvedValue({ id: 73, detalle: phase2Detail(), retiroAt: new Date(frozen.reserva.retiroAt), devolucionAt: new Date(frozen.reserva.devolucionAt) });
  db.actSnapshot.mockResolvedValue(snapshot);
  db.readFile.mockResolvedValue(signature);
  db.configuration.mockRejectedValue(new Error('Current configuration must never be read by a signed PDF'));
  db.vehicle.mockRejectedValue(new Error('Current fleet must never be read by a signed PDF'));
});

const expectSignatureGeometry = () => {
  const calls = drawImage.mock.calls.filter(([image]) => image.width === 640 && image.height === 160);
  expect(calls).toHaveLength(1);
  const [image, options] = calls[0];
  expect(image).toBeDefined(); expect(embedPng).toHaveBeenCalledWith(signature);
  expect(options!.width! / options!.height!).toBeCloseTo(4, 6);
  expect(options!.y!).toBeGreaterThan(60);
  const page = drawImage.mock.contexts[drawImage.mock.calls.indexOf(calls[0])];
  const pageTexts = drawText.mock.calls.filter((_, index) => drawText.mock.contexts[index] === page);
  expect(pageTexts.some(([value]) => value.includes('SHA-256 de la firma:'))).toBe(true);
  expect(pageTexts.filter(([value]) => value.includes('SHA-256')).every(([, point]) => point!.y! > 60)).toBe(true);
};

describe('Signed contract PDFs', () => {
  it('uses the frozen rent discount and net IVA total after live prices and discounts change', async () => {
    frozen.reserva.detalle = withRentalTax(phase2Detail({
      descuento: { tipo: 'porcentaje', valor: 10, monto: 12000 }, total: 117000,
    }));
    signedContract();
    contract.reserva.detalle = withRentalTax(phase2Detail({
      descuento: { tipo: 'monto', valor: 99999, monto: 99999 }, total: 999999,
    }));
    const before = structuredClone(frozen);
    const result = await buildRentalContractPdf(contract);
    expect(text()).toContain('Arriendo del vehículo $120.000');
    expect(text()).toContain('Descuento de arriendo (10%) $-12.000');
    expect(text()).toContain('Neto $117.000 IVA $22.230 TOTAL DEL ARRIENDO $139.230');
    expect(text().match(/Descuento de arriendo/g)).toHaveLength(1);
    expect(text()).not.toMatch(/99\.999|999\.999/);
    expect(frozen).toEqual(before);
    expectSignatureGeometry();
    expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
    await preview('contract-signed-discount-iva', result.content);
  });

  it('renders a draft and allowed card metadata without reading signatures or documents', async () => {
    const cardPhoto = { tipo: 'tarjeta_credito', mimeType: 'image/png', sizeBytes: 100, revision: 1, updatedAt: signedAt } as const;
    contract.documentos = [cardPhoto];
    const result = await buildRentalContractPdf(contract);
    expect(text()).toContain('Estado del contrato: Borrador');
    expect(text()).toContain('Titular original'); expect(text()).toContain('4242');
    expect(db.contract).toHaveBeenCalledWith(73); expect(db.readFile).not.toHaveBeenCalled(); expect(drawImage).not.toHaveBeenCalled();
    await preview('contract-draft', result.content);
  });

  it('keeps original terms, dates, people, category, coverage, prices and totals after extensions and fees', async () => {
    signedContract();
    contract.campos.nombre = 'Cliente cambiado después'; contract.campos.condiciones = 'Condiciones actuales diferentes';
    contract.campos.titularTarjeta = 'Titular cambiado'; contract.campos.montoGarantia = 900000;
    contract.reserva.detalle = phase2Detail({ total: 999999, precioDiario: 111111, dias: 30, categoriaRentacarNombre: 'Categoría actual cambiada', tarifaNombre: 'Tarifa actual cambiada', adicionales: [{ conceptoId: 'new', nombre: 'Cargo posterior', categoria: 'extra', cantidad: 1, cobro: 'unico', precioUnitario: 50000, total: 50000 }] });
    contract.reserva.devolucionAt = '2028-06-30T12:00:00Z'; contract.revision = 100;
    contract.signedSnapshot!.campos.nombre = 'Copia pública no autorizada';
    const result = await buildRentalContractPdf(contract);
    // El nombre del archivo lleva código del contrato, cliente y fecha/hora de emisión.
    expect(result.filename).toMatch(/^CTR-27-73-Cliente-original-firmado-\d{4}-\d{2}-\d{2}-\d{4}\.pdf$/);
    expect(text()).toContain('Estado del contrato: Activo (firmado)'); expect(text()).toContain('Cliente original firmado');
    expect(text()).toContain('FIN TERMINOS ORIGINALES'); expect(text()).toContain('Titular original');
    expect(text()).toContain('13-01-27'); expect(text()).toContain('$40.000'); expect(text()).toContain('$129.000');
    expect(text()).toContain('SEDAN guardado'); expect(text()).toContain('Daños y robo según póliza guardada.');
    expect(text()).toContain('SHA-256 del documento: ' + hashRentalSignedSnapshot(frozen));
    expect(text()).not.toMatch(/Cliente cambiado|Condiciones actuales|Titular cambiado|Categoría actual|Cargo posterior|999\.999|111\.111|2028|Nombre mutable|Copia pública/);
    expect(db.readFile).toHaveBeenCalledWith(contractKey, expect.any(String));
    expect(text()).not.toContain(contractKey); expect(text()).not.toContain('invalid.example'); expect(text()).not.toContain('d'.repeat(64));
    expect(text()).toContain(signatureHash); expectSignatureGeometry();
    expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled(); expect(db.booking).not.toHaveBeenCalled();
    await preview('contract-signed', result.content);
  });

  it.each(['devuelto_por_cobrar', 'finalizado', 'anulado'] as const)('keeps the original signed content for lifecycle state %s', async (estado) => {
    signedContract(); contract.estado = estado; contract.garantia = { estado: 'liberada', monto: 999999, retenidaAt: signedAt, liberadaAt: '2028-01-01T00:00:00Z' };
    await buildRentalContractPdf(contract);
    expect(text()).toContain('Estado del contrato: Activo (firmado)'); expect(text()).toContain('$350.000');
    expect(text()).not.toContain('999.999'); expect(text()).not.toContain('liberada'); expect(text()).not.toContain('2028');
  });

  it('uses the frozen signing copy even when a stale DTO still says draft and omits signing metadata', async () => {
    db.contract.mockResolvedValue(contractRow); contract.campos.nombre = 'Nombre de un DTO obsoleto';
    await buildRentalContractPdf(contract);
    expect(text()).toContain('Estado del contrato: Activo (firmado)'); expect(text()).toContain('Cliente original firmado');
    expect(text()).not.toContain('Nombre de un DTO obsoleto');
  });

  it('supports a JSON string returned by a model and computes the same canonical document hash', async () => {
    signedContract(); contractRow.signedSnapshot = JSON.stringify({ campos: frozen.campos, reserva: frozen.reserva });
    await buildRentalContractPdf(contract);
    expect(text()).toContain(hashRentalSignedSnapshot(frozen));
  });

  it('labels a signed direct contract as active even when its frozen reservation has no confirmed deposit', async () => {
    frozen.reserva.estado = 'pendiente'; signedContract();
    const result = await buildRentalContractPdf(contract);
    expect(text()).toContain('Estado del contrato: Activo (firmado)');
    expect(text()).not.toContain('Pendiente de depósito'); expect(text()).not.toContain('Estado del contrato: Borrador');
    await preview('contract-signed-direct-no-deposit', result.content);
  });

  it.each([null, '{invalid json', {}, { reserva: { id: 999 }, campos: {} }])('refuses a missing or malformed frozen snapshot (%s)', async (snapshot) => {
    signedContract(); contractRow.signedSnapshot = snapshot;
    await expect(buildRentalContractPdf(contract)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_SIGNED_SNAPSHOT' });
    expect(db.readFile).not.toHaveBeenCalled();
  });

  it('moves a long agreement signature and its hashes together onto a page with footer clearance', async () => {
    frozen.campos.condiciones = `${'Condición pactada de uso y devolución del vehículo. '.repeat(160)}FIN CONDICIONES EXTENSAS`;
    signedContract();
    const result = await buildRentalContractPdf(contract);
    expect((await PDFDocument.load(result.content)).getPageCount()).toBeGreaterThan(2);
    expect(text()).toContain('FIN CONDICIONES EXTENSAS'); expectSignatureGeometry();
    await preview('contract-signed-long', result.content);
  });

  it('does not render full PAN, CVV, card image URLs or unexpected sensitive properties', async () => {
    Object.assign(contract.campos, { ultimosCuatro: '4111111111111111', autorizacion: '4111-1111-1111-1111', cvv: 'CONFIDENTIAL_CVV', pan: '5555555555554444', cardPhoto: 'private-card-image.png' });
    await buildRentalContractPdf(contract);
    expect(text()).not.toMatch(/4111|5555555555554444|CONFIDENTIAL_CVV|private-card-image/); expect(drawImage).not.toHaveBeenCalled();
  });
});

describe('Confirmed and draft act PDFs', () => {
  it.each(['entrega', 'devolucion'] as const)('renders saved %s snapshot and the original recipient signature without loading the live booking', async (stage) => {
    act.stage = stage; signedAct();
    db.booking.mockRejectedValue(new Error('Confirmed act must not read current booking'));
    const result = await buildRentalActPdf(73, stage);
    expect(text()).toContain('Cliente original firmado'); expect(text()).toContain('Receptor original del acta');
    expect(text()).toContain('Estado de firma: Firmada'); expect(text()).toContain('$129.000'); expect(text()).toContain('SEDAN guardado');
    expect(text()).toContain('Daños y robo según póliza guardada.'); expect(text()).not.toContain('Nombre mutable');
    expect(db.act).toHaveBeenCalledWith({ where: { reservationId: 73, stage } });
    expect(db.readFile).toHaveBeenCalledWith(actKey, expect.any(String));
    expect(db.booking).not.toHaveBeenCalled(); expect(db.actSnapshot).not.toHaveBeenCalled(); expect(db.configuration).not.toHaveBeenCalled();
    expect(text()).not.toContain(actKey); expect(text()).not.toContain('invalid.example'); expectSignatureGeometry();
    await preview(`act-${stage}-signed`, result.content);
  });

  it('requires the saved confirmed snapshot and never silently regenerates it', async () => {
    signedAct(); act.snapshot = null;
    await expect(buildRentalActPdf(73, 'entrega')).rejects.toMatchObject({ code: 'RENTAL_ACT_PDF_SNAPSHOT' });
    expect(db.booking).not.toHaveBeenCalled(); expect(db.actSnapshot).not.toHaveBeenCalled();
  });

  it('rejects a signature read from a different act revision instead of pairing it with stale fields', async () => {
    signedAct(); actRow.revision++;
    await expect(buildRentalActPdf(73, 'entrega')).rejects.toMatchObject({ code: 'RENTAL_PDF_SIGNATURE' });
    expect(db.readFile).not.toHaveBeenCalled();
  });

  it('renders the stored act signature even when a DTO omits its optional firma field', async () => {
    db.act.mockResolvedValue(actRow);
    await buildRentalActPdf(73, 'entrega');
    expect(text()).toContain('Estado de firma: Firmada'); expect(text()).toContain('Receptor original del acta');
    expectSignatureGeometry();
  });

  it('prints only recorded facts for a legacy snapshot without saved coverage', async () => {
    delete act.snapshot!.detalle; signedAct();
    await buildRentalActPdf(73, 'entrega');
    expect(text()).toContain('Sin categoría'); expect(text()).not.toContain('Daños y robo'); expect(db.booking).not.toHaveBeenCalled();
  });

  it('accepts coverage saved directly in the act snapshot', async () => {
    const saved = act.snapshot!.detalle!;
    Object.assign(act.snapshot!, { categoriaRentacar: saved.categoriaRentacar, categoriaRentacarNombre: saved.categoriaRentacarNombre, seguro: saved.seguro });
    delete act.snapshot!.detalle; signedAct();
    await buildRentalActPdf(73, 'entrega');
    expect(text()).toContain('SEDAN guardado'); expect(text()).toContain('Daños y robo'); expect(db.booking).not.toHaveBeenCalled();
  });

  it.each(['entrega', 'devolucion'] as const)('prints the frozen PICKUP category of %s without consulting the current booking', async (stage) => {
    act.stage = stage;
    Object.assign(act.snapshot!, { categoriaRentacar: 'pickup-28', categoriaRentacarNombre: 'PICKUP 2.8' });
    delete act.snapshot!.detalle;
    const original = JSON.stringify(act.snapshot);
    signedAct();
    db.booking.mockRejectedValue(new Error('Confirmed act must not read current booking'));
    const result = await buildRentalActPdf(73, stage);
    expect(text()).toContain('Categoría Rent a Car: PICKUP 2.8');
    expect(text()).not.toContain('Sin categoría');
    expect(db.booking).not.toHaveBeenCalled();
    expect(db.configuration).not.toHaveBeenCalled();
    expect(db.vehicle).not.toHaveBeenCalled();
    expect(JSON.stringify(act.snapshot)).toBe(original);
    await preview(`act-${stage}-pickup-category`, result.content);
  });

  it.each([false, true])('keeps a pending preview marked Draft, including with a saved drawing (%s)', async (hasSignature) => {
    act.estado = 'pendiente'; act.snapshot = null; act.confirmedAt = null;
    if (hasSignature) signedAct();
    const result = await buildRentalActPdf(73, 'entrega');
    expect(text()).toContain('Estado de firma: Borrador'); expect(text()).toContain('Vista previa del borrador');
    expect(db.actSnapshot).toHaveBeenCalled();
    expect(drawImage.mock.calls.length).toBe(hasSignature ? 1 : 0);
    await preview(`act-draft${hasSignature ? '-drawing' : ''}`, result.content);
  });

  it('preserves all nine contained portrait/landscape photos and the signature within the 2 MiB budget', async () => {
    signedAct();
    act.expectedPhotoSlots = Array.from({ length: 9 }, (_, index) => index + 1);
    act.fotos = act.expectedPhotoSlots.map((slot) => ({ slot, revision: 1, mimeType: 'image/png', sizeBytes: 100, url: `/photos/${slot}` }));
    db.photo.mockImplementation(async (_id: number, _stage: string, slot: number) => ({
      bytes: await sharp({ create: { width: slot % 2 ? 160 : 900, height: slot % 2 ? 900 : 160, channels: 3, background: slot % 2 ? '#aaccee' : '#ddbb88' } }).png().toBuffer(),
    }));
    const result = await buildRentalActPdf(73, 'entrega');
    expect(db.photo).toHaveBeenCalledTimes(9); expect(result.content.length).toBeLessThanOrEqual(MAX_RENTAL_ACT_PDF_BYTES);
    for (let slot = 1; slot <= 9; slot++) expect(text()).toContain(`Foto ${slot}`);
    expectSignatureGeometry();
    const photos = drawImage.mock.calls.filter(([image]) => image.width !== 640);
    expect(photos).toHaveLength(9);
    for (const [image, options] of photos) {
      expect(options!.width! / options!.height!).toBeCloseTo(image.width / image.height, 5);
      expect(options!.y!).toBeGreaterThan(60);
    }
    const pages = photos.map((call) => drawImage.mock.contexts[drawImage.mock.calls.indexOf(call)]);
    expect(new Set(pages).size).toBe(1);
    expect(new Set(photos.map(([, options]) => options!.x!.toFixed(2))).size).toBeGreaterThanOrEqual(3);
    await preview('act-signed-nine-photos', result.content);
  });

  it('keeps a portrait signature and metadata above the footer after lengthy inspection notes and extras', async () => {
    signature = await sharp(Buffer.from('<svg width="160" height="640" xmlns="http://www.w3.org/2000/svg"><path d="M25 580 Q125 490 60 400 T90 220 Q25 150 120 30" stroke="#19344e" fill="none" stroke-width="4"/></svg>')).png().toBuffer();
    signatureHash = createHash('sha256').update(signature).digest('hex');
    actRow.signatureSha256 = signatureHash; db.readFile.mockResolvedValue(signature); signedAct();
    act.campos.estadoGeneral = `${'Inspección original guardada con observaciones extensas. '.repeat(35)}FIN_ESTADO`;
    act.campos.extras = Array.from({ length: 60 }, (_, index) => ({ id: `extra-${index}`, nombre: `Extra guardado ${index + 1}`, cantidad: 1, estado: 'entregado', notas: `${'Observación original del accesorio. '.repeat(6)}FIN_NOTA_${index + 1}` }));
    act.campos.observaciones = `${'Observación general guardada. '.repeat(130)}FIN ACTA EXTENSA`;
    const result = await buildRentalActPdf(73, 'entrega');
    expect(text()).toContain('FIN ACTA EXTENSA'); expect((await PDFDocument.load(result.content)).getPageCount()).toBeGreaterThan(2);
    expect(text()).toContain('FIN_ESTADO'); expect(text()).toContain('FIN_NOTA_60');
    for (const [, options] of drawText.mock.calls.filter(([, options]) => (options?.size ?? 0) >= 8)) {
      expect(options!.y!).toBeGreaterThan(60);
    }
    const [, point] = drawImage.mock.calls[0];
    expect(point!.width! / point!.height!).toBeCloseTo(0.25, 6); expect(point!.y!).toBeGreaterThan(60);
    expect(embedPng).toHaveBeenCalledWith(signature);
    const signaturePage = drawImage.mock.contexts[0];
    const metadata = drawText.mock.calls.filter(([value], index) => value.includes('SHA-256') && drawText.mock.contexts[index] === signaturePage);
    expect(metadata).toHaveLength(1); expect(metadata[0][1]!.y!).toBeGreaterThan(60);
    await preview('act-signed-long-portrait', result.content);
  });
});

describe('Signature integrity', () => {
  it.each(['contract', 'act'] as const)('rejects changed stored signature bytes for %s', async (kind) => {
    signedContract(); signedAct(); db.readFile.mockResolvedValue(Buffer.concat([signature, Buffer.from('tampered')]));
    const result = kind === 'contract' ? buildRentalContractPdf(contract) : buildRentalActPdf(73, 'entrega');
    await expect(result).rejects.toMatchObject({ code: 'RENTAL_PDF_SIGNATURE' }); expect(drawImage).not.toHaveBeenCalled();
  });

  it.each(['contract', 'act'] as const)('propagates a protected storage failure rather than producing a signed %s without its drawing', async (kind) => {
    signedContract(); signedAct(); db.readFile.mockRejectedValue(new Error('Storage unavailable'));
    const result = kind === 'contract' ? buildRentalContractPdf(contract) : buildRentalActPdf(73, 'entrega');
    await expect(result).rejects.toThrow('Storage unavailable');
  });

  it.each(['contract', 'act'] as const)('rejects incomplete signing records for %s', async (kind) => {
    signedContract(); signedAct();
    if (kind === 'contract') contractRow.signatureStorageKey = null; else actRow.signatureSha256 = null;
    const result = kind === 'contract' ? buildRentalContractPdf(contract) : buildRentalActPdf(73, 'entrega');
    await expect(result).rejects.toMatchObject({ code: 'RENTAL_PDF_SIGNATURE' }); expect(db.readFile).not.toHaveBeenCalled();
  });

  it('rejects non-PNG bytes even when their hash matches', async () => {
    signedContract(); const jpeg = await sharp(signature).jpeg().toBuffer();
    contractRow.signatureSha256 = createHash('sha256').update(jpeg).digest('hex'); db.readFile.mockResolvedValue(jpeg);
    await expect(buildRentalContractPdf(contract)).rejects.toMatchObject({ code: 'RENTAL_PDF_SIGNATURE' });
  });

  it('rejects an undecodable PNG without emitting a signed document', async () => {
    signedContract(); const broken = signature.subarray(0, 20);
    contractRow.signatureSha256 = createHash('sha256').update(broken).digest('hex'); db.readFile.mockResolvedValue(broken);
    await expect(buildRentalContractPdf(contract)).rejects.toMatchObject({ code: 'RENTAL_PDF_SIGNATURE' });
  });
});
