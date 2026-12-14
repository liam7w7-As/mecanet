import { AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { RentalBookingDetails, RentalDeposit, RentalReturnDetail, RentalTariff, RentalVehicleRateAssignment } from '@unithor/shared';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

export type StoredRentalVehicleRate = RentalTariff | RentalVehicleRateAssignment;
type StoredRentalDeposit = RentalDeposit & { comprobanteStorageKey?: string };

@Table({ tableName: 'rental_tariffs', timestamps: true, underscored: true })
export class RentalVehicleTariff extends Model<InferAttributes<RentalVehicleTariff>, InferCreationAttributes<RentalVehicleTariff>> {
  @PrimaryKey
  @Column({
    type: DataType.INTEGER, allowNull: false,
    references: { model: 'fleet_vehicles', key: 'id' }, onDelete: 'CASCADE',
  })
  declare fleetVehicleId: number;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalVehicleTariff): StoredRentalVehicleRate {
      const value = this.getDataValue('tarifa');
      return typeof value === 'string' ? JSON.parse(value) as StoredRentalVehicleRate : value;
    },
  })
  declare tarifa: StoredRentalVehicleRate;
}

@Table({
  tableName: 'rental_reservations', timestamps: true, underscored: true,
  indexes: [
    { name: 'rental_reservations_request_idx', unique: true, fields: ['request_id'] },
    { name: 'rental_reservations_schedule_idx', fields: ['fleet_vehicle_id', 'retiro_at', 'devolucion_at'] },
  ],
})
export class RentalBooking extends Model<InferAttributes<RentalBooking>, InferCreationAttributes<RentalBooking>> {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: CreationOptional<number>;

  @Column({ type: DataType.STRING(36), allowNull: false })
  declare requestId: string;

  @Column({
    type: DataType.INTEGER, allowNull: false,
    references: { model: 'fleet_vehicles', key: 'id' }, onDelete: 'RESTRICT',
  })
  declare fleetVehicleId: number;

  @Column({
    type: DataType.INTEGER, allowNull: true,
    references: { model: 'clients', key: 'id' }, onDelete: 'SET NULL',
  })
  declare clientId: number | null;

  @Column({ type: DataType.INTEGER, allowNull: true,
    references: { model: 'rental_agreement_clients', key: 'id' }, onDelete: 'RESTRICT' })
  declare agreementClientId: CreationOptional<number | null>;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare createdBy: number;

  @Column({ type: DataType.STRING(15), allowNull: false })
  declare patente: string;

  @Column({ type: DataType.STRING(180), allowNull: false })
  declare nombre: string;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalBooking): RentalBookingDetails {
      const value = this.getDataValue('detalle');
      return typeof value === 'string' ? JSON.parse(value) as RentalBookingDetails : value;
    },
  })
  declare detalle: RentalBookingDetails;

  @Column({ type: DataType.DATE, allowNull: false })
  declare retiroAt: Date;

  @Column({ type: DataType.DATE, allowNull: false })
  declare devolucionAt: Date;

  @Column(DataType.DATE)
  declare entregadoAt: CreationOptional<Date | null>;

  @Column(DataType.DATE)
  declare devueltoAt: CreationOptional<Date | null>;

  @Column({
    type: DataType.JSON,
    allowNull: true,
    get(this: RentalBooking): RentalReturnDetail | null {
      const value = this.getDataValue('cierreDevolucion');
      return typeof value === 'string' ? JSON.parse(value) as RentalReturnDetail : value ?? null;
    },
  })
  declare cierreDevolucion: CreationOptional<RentalReturnDetail | null>;

  @Column(DataType.DATE)
  declare canceladoAt: CreationOptional<Date | null>;

  @Column({
    type: DataType.JSON,
    get(this: RentalBooking): StoredRentalDeposit | null {
      const value = this.getDataValue('deposito');
      return typeof value === 'string' ? JSON.parse(value) as StoredRentalDeposit : value;
    },
  })
  declare deposito: CreationOptional<StoredRentalDeposit | null>;

  @Column(DataType.DATE)
  declare depositoInformadoAt: CreationOptional<Date | null>;

  @Column(DataType.DATE)
  declare depositoConfirmadoAt: CreationOptional<Date | null>;

  @Column(DataType.STRING(300))
  declare depositoRechazado: CreationOptional<string | null>;

  @Column(DataType.INTEGER)
  declare depositoRevisadoPor: CreationOptional<number | null>;

  @Column({ type: DataType.DATE, allowNull: true })
  declare noShowAt: CreationOptional<Date | null>;
  @Column({ type: DataType.DATE, allowNull: true })
  declare depositoPerdidoAt: CreationOptional<Date | null>;

  declare createdAt: CreationOptional<Date>;
}
