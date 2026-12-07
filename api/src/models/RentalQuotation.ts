import { AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreateRentalQuotation, RentalBookingDetails } from '@unithor/shared';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({
  tableName: 'rental_quotations', timestamps: true, underscored: true,
  indexes: [
    { name: 'rental_quotations_request_unique', unique: true, fields: ['request_id'] },
    { name: 'rental_quotations_reservation_unique', unique: true, fields: ['reservation_id'] },
    { name: 'rental_quotations_created_idx', fields: ['created_at', 'id'] },
  ],
})
export class RentalQuotation extends Model<InferAttributes<RentalQuotation>, InferCreationAttributes<RentalQuotation>> {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: CreationOptional<number>;

  @Column({ type: DataType.STRING(36), allowNull: false })
  declare requestId: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'fleet_vehicles', key: 'id' }, onDelete: 'RESTRICT' })
  declare fleetVehicleId: number;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'clients', key: 'id' }, onDelete: 'SET NULL' })
  declare clientId: number | null;

  @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT' })
  declare createdBy: number;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalQuotation): CreateRentalQuotation {
      const value = this.getDataValue('input');
      return typeof value === 'string' ? JSON.parse(value) as CreateRentalQuotation : value;
    },
  })
  declare input: CreateRentalQuotation;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalQuotation): RentalBookingDetails {
      const value = this.getDataValue('detalle');
      return typeof value === 'string' ? JSON.parse(value) as RentalBookingDetails : value;
    },
  })
  declare detalle: RentalBookingDetails;

  @Column({ type: DataType.DATE, allowNull: true })
  declare cancelledAt: CreationOptional<Date | null>;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' })
  declare reservationId: CreationOptional<number | null>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
