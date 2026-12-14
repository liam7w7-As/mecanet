import { Column, DataType, Index, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({ tableName: 'rental_category_images', timestamps: true, underscored: true })
export class RentalCategoryImage extends Model<InferAttributes<RentalCategoryImage>, InferCreationAttributes<RentalCategoryImage>> {
  @PrimaryKey
  @Column(DataType.STRING(36))
  declare id: string;

  @Index('rental_category_images_category_idx')
  @Column({ type: DataType.STRING(60), allowNull: false })
  declare categoryId: string;

  @Index({ name: 'rental_category_images_request_position_unique', unique: true })
  @Column({ type: DataType.STRING(36), allowNull: false })
  declare requestId: string;

  @Index({ name: 'rental_category_images_request_position_unique', unique: true })
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare position: number;

  @Column({ type: DataType.STRING(150), allowNull: false })
  declare nombre: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare storageKey: string;

  @Column({ type: DataType.STRING(64), allowNull: false })
  declare sha256: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare createdBy: number;

  // Retain the object for quotation snapshots, even after removing it from the category.
  @Column({ type: DataType.DATE, allowNull: true })
  declare archivedAt: CreationOptional<Date | null>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
