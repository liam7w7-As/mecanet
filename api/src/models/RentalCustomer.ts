import { AutoIncrement, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({ tableName: 'rental_customers', timestamps: true, underscored: true,
  indexes: [{ name: 'rental_customers_rut_unique', unique: true, fields: ['rut'] }],
})
export class RentalCustomer extends Model<InferAttributes<RentalCustomer>, InferCreationAttributes<RentalCustomer>> {
  @PrimaryKey @AutoIncrement @Column(DataType.INTEGER) declare id: CreationOptional<number>;
  @Column({ type: DataType.STRING(180), allowNull: false }) declare nombre: string;
  @Column(DataType.STRING(20)) declare rut: string | null;
  @Column({ type: DataType.STRING(180), allowNull: false }) declare email: string;
  @Column({ type: DataType.STRING(30), allowNull: false }) declare telefono: string;
}
