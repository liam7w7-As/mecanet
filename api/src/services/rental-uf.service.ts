import { toRentalLocalTime } from '@unithor/shared';

import { UfRate } from '../models/UfRate.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

import type { RentalUfSnapshot } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const SOURCE_TIMEOUT_MS = 8_000;
const pending = new Map<string, Promise<number>>();

const civilDate = (date: Date): string => toRentalLocalTime(date).slice(0, 10);

const assertCivilDate = (value: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('La fecha de la UF debe usar el formato AAAA-MM-DD');
  const [year, month, day] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(year!, month! - 1, day!));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month! - 1 || probe.getUTCDate() !== day) {
    throw new Error('La fecha de la UF no es válida');
  }
  return value;
};

const validateValue = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed <= 0 || parsed >= 1_000_000) {
    throw new Error('La fuente entregó un valor de UF fuera de rango');
  }
  return Math.round(parsed * 100) / 100;
};

async function requestJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'UNITHOR/1.0 (rent-a-car UF cache)' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`La fuente de UF respondió HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

const readSerie = (payload: unknown, expected: string): number => {
  const serie = (payload as { serie?: Array<{ fecha?: string; valor?: unknown }> } | null)?.serie;
  const entry = Array.isArray(serie) ? serie.find((item) => item?.fecha === expected) : null;
  if (!entry) throw new Error('Findic no publicó la UF para esa fecha');
  return validateValue(entry.valor);
};

const sourceUrl = (fecha: string): string => {
  const [year, month, day] = fecha.split('-');
  return `https://findic.cl/api/uf/${day}-${month}-${year}`;
};

async function fetchUf(fecha: string): Promise<number> {
  try {
    return readSerie(await requestJson(sourceUrl(fecha)), fecha);
  } catch (error) {
    logger.warn({ error, fecha }, 'No se pudo consultar la UF en Findic');
    throw ApiError.unprocessable(`No se pudo obtener la UF del ${fecha} desde Findic. Reintenta.`);
  }
}

/** Cache exact Chilean civil dates; never substitute another day's UF. */
async function getRentalUfForDate(rawDate: string, transaction?: Transaction): Promise<RentalUfSnapshot> {
  const fecha = assertCivilDate(rawDate);
  const cached = await UfRate.findByPk(fecha, { transaction });
  if (cached) return { fecha: cached.fecha, valor: cached.valor, fuente: cached.fuente };
  let lookup = pending.get(fecha);
  if (!lookup) {
    lookup = fetchUf(fecha).finally(() => pending.delete(fecha));
    pending.set(fecha, lookup);
  }
  const valor = await lookup;
  const fuente = 'findic.cl';
  await UfRate.upsert({ fecha, valor, fuente }, { transaction });
  return { fecha, valor, fuente };
}

export const getRentalUf = (date = new Date(), transaction?: Transaction): Promise<RentalUfSnapshot> =>
  getRentalUfForDate(civilDate(date), transaction);

export function startRentalUfWorker(): () => void {
  const sync = () => {
    void getRentalUf(new Date()).catch((error: unknown) => {
      logger.warn({ error }, 'No se pudo sincronizar la UF del día');
    });
  };
  const initial = setTimeout(sync, 2_000);
  initial.unref();
  const interval = setInterval(sync, 6 * 60 * 60 * 1_000);
  interval.unref();
  return () => {
    clearTimeout(initial);
    clearInterval(interval);
  };
}
