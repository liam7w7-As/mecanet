import { AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { RentalResourceInput, RentalResourceTrigger } from '@unithor/shared';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({ tableName: 'rental_resources', timestamps: true, underscored: true })
export class RentalResource extends Model<InferAttributes<RentalResource>, InferCreationAttributes<RentalResource>> {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: CreationOptional<number>;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({ type: DataType.STRING(150), allowNull: false })
  declare nombre: string;

  @Column({ type: DataType.STRING(24), allowNull: false })
  declare categoria: RentalResourceInput['categoria'];

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalResource): RentalResourceTrigger[] {
      const value = this.getDataValue('envios');
      return typeof value === 'string' ? JSON.parse(value) as RentalResourceTrigger[] : value;
    },
  })
  declare envios: RentalResourceTrigger[];

  @Column({ type: DataType.BOOLEAN, allowNull: false })
  declare activo: boolean;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare storageKey: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare filename: string;

  @Column({ type: DataType.STRING(80), allowNull: false })
  declare mimeType: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare sizeBytes: number;

  // Stable identity for the four examples, independent of editable metadata.
  @Column({ type: DataType.STRING(24), allowNull: true, unique: 'rental_resources_sample_key_unique' })
  declare sampleKey: CreationOptional<string | null>;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL', onUpdate: 'CASCADE' })
  declare updatedBy: CreationOptional<number | null>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
