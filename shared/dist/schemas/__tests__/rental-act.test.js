import { describe, expect, it } from 'vitest';
import { rentalActFieldsSchema, rentalActSignatureSchema, rentalActWriteSchema } from '../rental-act.schema.js';
import { createDirectRentalContractSchema } from '../rental-contract.schema.js';
const campos = {
    fecha: null, kilometraje: 34000, combustible: 'Lleno', estadoGeneral: 'Sin observaciones', observaciones: '',
    entregadoPor: 'Operador', recibidoPor: 'Cliente', extras: [{ id: 'silla-bebe', nombre: 'Silla de bebé', cantidad: 2, estado: 'entregado', notas: '' }],
};
describe('Actas y contratos directos Rent a Car', () => {
    it('registra el estado y cantidad de los extras sin introducir precios o recargos', () => {
        expect(rentalActFieldsSchema.parse(campos).extras[0]).toMatchObject({ cantidad: 2, estado: 'entregado' });
        expect(rentalActFieldsSchema.safeParse({ ...campos, recargo: 10000 }).success).toBe(false);
        expect(rentalActFieldsSchema.safeParse({ ...campos, extras: [{ ...campos.extras[0], precio: 1000 }] }).success).toBe(false);
    });
    it('protege el manifiesto de fotos y la revisión del acta', () => {
        expect(rentalActWriteSchema.parse({ revision: 0, campos, expectedPhotoSlots: [1, 3, 9] }).expectedPhotoSlots).toEqual([1, 3, 9]);
        for (const slots of [[1, 1], [0], [10]])
            expect(rentalActWriteSchema.safeParse({ revision: 1, campos, expectedPhotoSlots: slots }).success).toBe(false);
        expect(rentalActWriteSchema.safeParse({ revision: -1, campos, expectedPhotoSlots: [] }).success).toBe(false);
    });
    it('rechaza kilómetros negativos, extras ambiguos y estados inexistentes', () => {
        expect(rentalActFieldsSchema.safeParse({ ...campos, kilometraje: -1 }).success).toBe(false);
        expect(rentalActFieldsSchema.safeParse({ ...campos, extras: [campos.extras[0], campos.extras[0]] }).success).toBe(false);
        expect(rentalActFieldsSchema.safeParse({ ...campos, extras: [{ ...campos.extras[0], estado: 'perdido' }] }).success).toBe(false);
    });
    it('no admite confirmar el estado ni alterar la cabecera histórica desde el guardado', () => {
        expect(rentalActWriteSchema.safeParse({ revision: 1, campos, expectedPhotoSlots: [], estado: 'confirmada' }).success).toBe(false);
        expect(rentalActWriteSchema.safeParse({ revision: 1, campos, expectedPhotoSlots: [], snapshot: { total: 1 } }).success).toBe(false);
    });
    it('firma una revisión numérica con PNG y nombre, sin aceptar propiedades para alterar el acta', () => {
        const signature = { revision: 5, nombre: ' Cliente ', firma: `data:image/png;base64,${'A'.repeat(120)}` };
        expect(rentalActSignatureSchema.parse(signature).nombre).toBe('Cliente');
        for (const patch of [{ revision: -1 }, { revision: '5' }, { firma: '' }, { nombre: ' ' }, { firma: 'data:image/jpeg;base64,AAAA' }, { campos }, { signedAt: '2026-12-08T15:00:00Z' }]) {
            expect(rentalActSignatureSchema.safeParse({ ...signature, ...patch }).success).toBe(false);
        }
    });
    it('permite precargar un contrato directo pero mantiene las validaciones del arriendo', () => {
        const arriendo = { requestId: '4657f68f-9f4c-4fa6-9bfc-5db181bf5e66', fleetVehicleId: 1, clientId: null,
            nombre: 'Cliente', email: 'cliente@example.com', telefono: '', rut: '', precioDiario: 30000, cargos: [], notas: '',
            lugarRetiro: 'Central', lugarDevolucion: 'Central', retiroAt: '2026-12-10T12:00:00Z', devolucionAt: '2026-12-11T12:00:00Z' };
        expect(createDirectRentalContractSchema.safeParse({ arriendo }).success).toBe(true);
        expect(createDirectRentalContractSchema.safeParse({ arriendo: { ...arriendo, precioDiario: 0 } }).success).toBe(false);
        expect(createDirectRentalContractSchema.safeParse({ arriendo, estado: 'activo' }).success).toBe(false);
    });
});
