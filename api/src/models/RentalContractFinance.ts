import { AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

const reservation = { type: DataType.INTEGER, allowNull: false, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' };

@Table({ tableName: 'rental_contract_payments', timestamps: true, underscored: true })
export class RentalContractPaymentEntry extends Model<InferAttributes<RentalContractPaymentEntry>, InferCreationAttributes<RentalContractPaymentEntry>> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER) declare id: CreationOptional<number>;
  @Column(reservation) declare reservationId: number;
  @Column({ type: DataType.STRING(36), allowNull: false, unique: 'rental_contract_payments_request_unique' }) declare requestId: string;
  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false }) declare monto: number;
  @Column({ type: DataType.STRING(16), allowNull: false }) declare metodo: 'efectivo' | 'transferencia' | 'tarjeta';
  @Column({ type: DataType.STRING(100), allowNull: false }) declare referencia: string;
  @Column({ type: DataType.STRING(500), allowNull: false }) declare notas: string;
  @Column({ type: DataType.INTEGER, allowNull: false }) declare actorId: number;
  declare createdAt: CreationOptional<Date>;
}

@Table({ tableName: 'rental_contract_charges', timestamps: true, underscored: true })
export class RentalContractChargeEntry extends Model<InferAttributes<RentalContractChargeEntry>, InferCreationAttributes<RentalContractChargeEntry>> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER) declare id: CreationOptional<number>;
  @Column(reservation) declare reservationId: number;
  @Column({ type: DataType.STRING(36), allowNull: false, unique: 'rental_contract_charges_request_unique' }) declare requestId: string;
  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false }) declare monto: number;
  @Column({ type: DataType.STRING(180), allowNull: false }) declare nombre: string;
  @Column({ type: DataType.INTEGER, allowNull: false }) declare actorId: number;
  declare createdAt: CreationOptional<Date>;
}

@Table({ tableName: 'rental_contract_events', timestamps: true, updatedAt: false, underscored: true })
export class RentalContractEvent extends Model<InferAttributes<RentalContractEvent>, InferCreationAttributes<RentalContractEvent>> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER) declare id: CreationOptional<number>;
  @Column(reservation) declare reservationId: number;
  @Column({ type: DataType.STRING(36), allowNull: true, unique: 'rental_contract_events_request_unique' }) declare requestId: CreationOptional<string | null>;
  @Column({ type: DataType.STRING(60), allowNull: false }) declare kind: string;
  @Column({ type: DataType.INTEGER, allowNull: true }) declare actorId: number | null;
  @Column({ type: DataType.JSON, allowNull: false, get(this: RentalContractEvent): Record<string, unknown> {
    const raw = this.getDataValue('detail'); return typeof raw === 'string' ? JSON.parse(raw) as Record<string, unknown> : raw;
  } }) declare detail: Record<string, unknown>;
  declare createdAt: CreationOptional<Date>;
}
