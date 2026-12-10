import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

/** One row per Chilean civil day. Published values are immutable, so the cache never expires. */
@Table({ tableName: 'uf_rates', timestamps: true, underscored: true })
export class UfRate extends Model<InferAttributes<UfRate>, InferCreationAttributes<UfRate>> {
  @PrimaryKey
  @Column(DataType.DATEONLY)
  declare fecha: string;

  @Column({
    type: DataType.DECIMAL(12, 2), allowNull: false,
    get(this: UfRate): number {
      const value = this.getDataValue('valor');
      return typeof value === 'string' ? Number(value) : value;
    },
  })
  declare valor: number;

  @Column({ type: DataType.STRING(40), allowNull: false, defaultValue: 'findic.cl' })
  declare fuente: CreationOptional<string>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
