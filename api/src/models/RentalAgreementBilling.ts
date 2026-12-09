import { AutoIncrement, BelongsTo, Column, DataType, HasMany, Model, PrimaryKey, Table } from 'sequelize-typescript';

import { RentalBooking } from './Rental.js';

import type { CreationOptional, InferAttributes, InferCreationAttributes, NonAttribute } from 'sequelize';

@Table({
  tableName: 'rental_agreement_billing_periods', timestamps: true, underscored: true,
  indexes: [{ name: 'rental_agreement_period_start_unique', unique: true, fields: ['reservation_id', 'desde'] }],
})
export class RentalAgreementBillingPeriod extends Model<InferAttributes<RentalAgreementBillingPeriod>, InferCreationAttributes<RentalAgreementBillingPeriod>> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER) declare id: CreationOptional<number>;
  @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' })
  declare reservationId: number;
  @Column({ type: DataType.DATEONLY, allowNull: false }) declare desde: string;
  @Column({ type: DataType.DATEONLY, allowNull: false }) declare hasta: string;
  @Column({ type: DataType.DATEONLY, allowNull: false }) declare facturarAt: string;
  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false }) declare monto: number;
  @Column(DataType.STRING(100)) declare invoiceFolio: CreationOptional<string | null>;
  @Column(DataType.DATEONLY) declare invoiceFecha: CreationOptional<string | null>;
  @Column(DataType.INTEGER) declare invoiceActorId: CreationOptional<number | null>;
  @Column(DataType.STRING(255)) declare invoiceStorageKey: CreationOptional<string | null>;
  @Column(DataType.STRING(64)) declare invoiceSha256: CreationOptional<string | null>;

  @BelongsTo(() => RentalBooking, 'reservationId') declare booking?: NonAttribute<RentalBooking>;
  @HasMany(() => RentalAgreementBillingPayment, 'periodId') declare payments?: NonAttribute<RentalAgreementBillingPayment[]>;
}

@Table({
  tableName: 'rental_agreement_billing_payments', timestamps: true, underscored: true,
  indexes: [
    { name: 'rental_agreement_payment_request_unique', unique: true, fields: ['request_id'] },
    { name: 'rental_agreement_payment_period_idx', fields: ['period_id'] },
  ],
})
export class RentalAgreementBillingPayment extends Model<InferAttributes<RentalAgreementBillingPayment>, InferCreationAttributes<RentalAgreementBillingPayment>> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER) declare id: CreationOptional<number>;
  @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'rental_agreement_billing_periods', key: 'id' }, onDelete: 'RESTRICT' })
  declare periodId: number;
  @Column({ type: DataType.STRING(36), allowNull: false }) declare requestId: string;
  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false }) declare monto: number;
  @Column({ type: DataType.DATEONLY, allowNull: false }) declare fecha: string;
  @Column({ type: DataType.STRING(16), allowNull: false }) declare metodo: 'efectivo' | 'transferencia' | 'tarjeta';
  @Column({ type: DataType.STRING(100), allowNull: false }) declare referencia: string;
  @Column({ type: DataType.INTEGER, allowNull: false }) declare actorId: number;
  @Column({ type: DataType.STRING(255), allowNull: false }) declare proofStorageKey: string;
  @Column({ type: DataType.STRING(80), allowNull: false }) declare proofMimeType: string;
  @Column({ type: DataType.STRING(64), allowNull: false }) declare proofSha256: string;
  declare createdAt: CreationOptional<Date>;
}
