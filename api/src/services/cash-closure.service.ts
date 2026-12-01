import { PAYMENT_METHODS } from '@unithor/shared';
import { fn, col, Op, Transaction, DatabaseError } from 'sequelize';

import { sequelize } from '../config/database.js';
import { CashClosure } from '../models/CashClosure.js';
import { CashMovement } from '../models/CashMovement.js';
import { Payment } from '../models/Payment.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

import type { PaymentMethodTotals } from '../models/CashClosure.js';
import type { CloseCashDayInput, PaymentMethod } from '@unithor/shared';
import type { Transaction as SequelizeTransaction } from 'sequelize';

interface MethodAggregate {
  metodo: string | null;
  total: string | number | null;
}

interface MovementAggregate extends MethodAggregate {
  tipo: string;
}

export interface CashClosurePublic {
  id: number;
  fecha: string;
  totalesPorMetodo: PaymentMethodTotals;
  totalConfirmado: number;
  totalIngresosManuales: number;
  totalEgresos: number;
  totalNeto: number;
  efectivoEsperado: number;
  efectivoDeclarado: number;
  diferenciaEfectivo: number;
  observaciones: string | null;
  closedBy: number | null;
  closedAt: Date;
  closer: { id: number; nombre: string } | null;
}

export interface DailyCashSummary {
  fecha: string;
  isClosed: boolean;
  postClosureExpenses: { count: number; total: number };
  totals: {
    confirmedTotal: number;
    manualIncomeTotal: number;
    expenseTotal: number;
    netTotal: number;
    expectedCash: number;
    // Nombres históricos de la API: incluyen abonos de todos los métodos.
    pendingTransferCount: number;
    pendingTransferAmount: number;
    byMethod: PaymentMethodTotals;
    manualIncomeByMethod: PaymentMethodTotals;
    expenseByMethod: PaymentMethodTotals;
  };
  closure: CashClosurePublic | null;
}

const closerInclude = {
  model: User,
  as: 'closer',
  attributes: ['id', 'nombre'],
};

const moneyValue = (value: number): number => Math.round(value * 100) / 100;

/**
 * Keep the open-day check and its aggregates in one serializable transaction.
 * Concurrent inserts into an open date can deadlock on InnoDB range locks;
 * retry the whole rolled-back operation so callers receive the business result.
 * File storage and notifications must stay outside this callback.
 */
export const withAccountingTransaction = async <T>(
  work: (transaction: SequelizeTransaction) => Promise<T>,
): Promise<T> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await sequelize.transaction(
        { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE },
        work,
      );
    } catch (error) {
      const code = error instanceof DatabaseError
        ? (error.parent as Error & { code?: string }).code
        : undefined;
      if (code !== 'ER_LOCK_DEADLOCK') throw error;
      if (attempt >= 3) {
        throw ApiError.conflict('La caja está siendo modificada por otra operación. Reintente');
      }
    }
  }
};

const emptyMethodTotals = (): PaymentMethodTotals => ({
  efectivo: 0,
  transferencia: 0,
  tarjeta_debito: 0,
  tarjeta_credito: 0,
  cheque: 0,
  otro: 0,
});

export const getAccountingDate = (date: Date): string => date.toISOString().slice(0, 10);

const getDateRange = (fecha: string): { start: Date; end: Date } => ({
  start: new Date(`${fecha}T00:00:00.000Z`),
  end: new Date(`${fecha}T23:59:59.999Z`),
});

const toClosurePublic = (closure: CashClosure): CashClosurePublic => ({
  id: closure.id,
  fecha: closure.fecha,
  totalesPorMetodo: closure.totalesPorMetodo,
  totalConfirmado: Number(closure.totalConfirmado),
  totalIngresosManuales: Number(closure.totalIngresosManuales),
  totalEgresos: Number(closure.totalEgresos),
  totalNeto: Number(closure.totalNeto),
  efectivoEsperado: Number(closure.efectivoEsperado),
  efectivoDeclarado: Number(closure.efectivoDeclarado),
  diferenciaEfectivo: Number(closure.diferenciaEfectivo),
  observaciones: closure.observaciones,
  closedBy: closure.closedBy,
  closedAt: closure.closedAt,
  closer: closure.closer
    ? { id: closure.closer.id, nombre: closure.closer.nombre }
    : null,
});

const getAggregates = async (
  fecha: string,
  transaction?: SequelizeTransaction,
): Promise<DailyCashSummary['totals']> => {
  const { start, end } = getDateRange(fecha);
  const [methodRows, movementRows, pendingTransferCount, pendingTransferAmount] = await Promise.all([
    Payment.findAll({
      attributes: ['metodo', [fn('SUM', col('monto')), 'total']],
      where: { estado: 'confirmado', fecha: { [Op.between]: [start, end] } },
      group: ['metodo'],
      raw: true,
      transaction,
    }) as unknown as Promise<MethodAggregate[]>,
    CashMovement.findAll({
      attributes: ['tipo', 'metodo', [fn('SUM', col('monto')), 'total']],
      where: { ledger: 'taller', voidedAt: null, fecha: { [Op.between]: [start, end] } },
      group: ['tipo', 'metodo'],
      raw: true,
      transaction,
    }) as unknown as Promise<MovementAggregate[]>,
    Payment.count({
      where: {
        estado: 'por_verificar',
        fecha: { [Op.between]: [start, end] },
      },
      transaction,
    }),
    Payment.sum('monto', {
      where: {
        estado: 'por_verificar',
        fecha: { [Op.between]: [start, end] },
      },
      transaction,
    }),
  ]);

  const byMethod = emptyMethodTotals();
  const manualIncomeByMethod = emptyMethodTotals();
  const expenseByMethod = emptyMethodTotals();
  for (const row of methodRows) {
    if (row.metodo && PAYMENT_METHODS.includes(row.metodo as PaymentMethod)) {
      byMethod[row.metodo as PaymentMethod] = moneyValue(Number(row.total ?? 0));
    }
  }

  for (const row of movementRows) {
    if (!row.metodo || !PAYMENT_METHODS.includes(row.metodo as PaymentMethod)) continue;
    const totals = row.tipo === 'ingreso' ? manualIncomeByMethod : expenseByMethod;
    totals[row.metodo as PaymentMethod] = moneyValue(Number(row.total ?? 0));
  }

  const confirmedTotal = moneyValue(
    Object.values(byMethod).reduce((total, amount) => total + amount, 0),
  );
  const manualIncomeTotal = moneyValue(
    Object.values(manualIncomeByMethod).reduce((total, amount) => total + amount, 0),
  );
  const expenseTotal = moneyValue(
    Object.values(expenseByMethod).reduce((total, amount) => total + amount, 0),
  );

  return {
    confirmedTotal,
    manualIncomeTotal,
    expenseTotal,
    netTotal: moneyValue(confirmedTotal + manualIncomeTotal - expenseTotal),
    expectedCash: moneyValue(
      byMethod.efectivo + manualIncomeByMethod.efectivo - expenseByMethod.efectivo,
    ),
    pendingTransferCount,
    pendingTransferAmount: moneyValue(Number(pendingTransferAmount ?? 0)),
    byMethod,
    manualIncomeByMethod,
    expenseByMethod,
  };
};

export const getDailyCashSummary = async (fecha: string): Promise<DailyCashSummary> => {
  const [totals, closure] = await Promise.all([
    getAggregates(fecha),
    CashClosure.findOne({ where: { fecha }, include: [closerInclude] }),
  ]);

  const lateWhere = { ledger: 'taller' as const, afterClosureId: closure?.id ?? 0, tipo: 'egreso' as const, voidedAt: null };
  const [lateCount, lateTotal] = closure ? await Promise.all([
    CashMovement.count({ where: lateWhere }),
    CashMovement.sum('monto', { where: lateWhere }),
  ]) : [0, 0];
  return {
    fecha,
    isClosed: closure !== null,
    postClosureExpenses: { count: lateCount, total: moneyValue(Number(lateTotal ?? 0)) },
    totals,
    closure: closure ? toClosurePublic(closure) : null,
  };
};

export const assertAccountingDateOpen = async (
  date: Date,
  transaction: SequelizeTransaction,
): Promise<void> => {
  const fecha = getAccountingDate(date);
  // The range lock also protects dates without a closure row from a concurrent close.
  const closure = await CashClosure.findOne({
    where: { fecha }, transaction, lock: transaction.LOCK.SHARE,
  });
  if (closure) {
    throw ApiError.badRequest(`La caja del ${fecha} ya está cerrada y no admite movimientos`);
  }
};

export const closeCashDay = async (
  data: CloseCashDayInput,
  userId: number,
): Promise<DailyCashSummary> => {
  await withAccountingTransaction(
    async (transaction) => {
      const existing = await CashClosure.findOne({
        where: { fecha: data.fecha },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (existing) throw ApiError.conflict('La jornada seleccionada ya fue cerrada');

      const totals = await getAggregates(data.fecha, transaction);
      if (totals.pendingTransferCount > 0) {
        throw ApiError.badRequest(
          `No se puede cerrar la jornada: existen ${totals.pendingTransferCount} abono(s) pendientes de verificación`,
        );
      }

      const efectivoDeclarado = moneyValue(Number(data.efectivoDeclarado));
      const efectivoEsperado = totals.expectedCash;
      await CashClosure.create(
        {
          fecha: data.fecha,
          totalesPorMetodo: totals.byMethod,
          totalConfirmado: totals.confirmedTotal,
          totalIngresosManuales: totals.manualIncomeTotal,
          totalEgresos: totals.expenseTotal,
          totalNeto: totals.netTotal,
          efectivoEsperado,
          efectivoDeclarado,
          diferenciaEfectivo: moneyValue(efectivoDeclarado - efectivoEsperado),
          observaciones: data.observaciones || null,
          closedBy: userId,
          closedAt: new Date(),
        },
        { transaction },
      );
    },
  );

  return getDailyCashSummary(data.fecha);
};
