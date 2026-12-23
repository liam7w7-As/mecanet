import { AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({ tableName: 'warehouse_transfer_requests', underscored: true, timestamps: true })
export class WarehouseTransferRequest extends Model<
  InferAttributes<WarehouseTransferRequest>, InferCreationAttributes<WarehouseTransferRequest>
> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER)
  declare id: CreationOptional<number>;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare workOrderRequestId: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare catalogItemId: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare originWarehouseId: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare destinationWarehouseId: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare cantidad: number;

  @Column({ type: DataType.ENUM('pendiente', 'entregada', 'rechazada'), allowNull: false })
  declare estado: 'pendiente' | 'entregada' | 'rechazada';

  @Column(DataType.INTEGER)
  declare requestedBy: number | null;

  @Column(DataType.INTEGER)
  declare reviewedBy: number | null;

  @Column(DataType.DATE)
  declare reviewedAt: Date | null;

  @Column(DataType.STRING(120))
  declare referencia: string | null;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
