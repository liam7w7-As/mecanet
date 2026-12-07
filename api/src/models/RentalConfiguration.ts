import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { RentalConfiguration as RentalConfigurationData } from '@unithor/shared';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({ tableName: 'rental_configurations', timestamps: true, underscored: true })
export class RentalConfiguration extends Model<InferAttributes<RentalConfiguration>, InferCreationAttributes<RentalConfiguration>> {
  @PrimaryKey
  @Column(DataType.INTEGER)
  declare id: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalConfiguration): RentalConfigurationData {
      const value = this.getDataValue('configuration');
      return typeof value === 'string' ? JSON.parse(value) as RentalConfigurationData : value;
    },
  })
  declare configuration: RentalConfigurationData;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL', onUpdate: 'CASCADE' })
  declare updatedBy: CreationOptional<number | null>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
