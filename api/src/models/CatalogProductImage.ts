import { Column, DataType, Index, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

@Table({ tableName: 'catalog_product_images', timestamps: true, underscored: true })
export class CatalogProductImage extends Model<InferAttributes<CatalogProductImage>, InferCreationAttributes<CatalogProductImage>> {
  @PrimaryKey
  @Column(DataType.STRING(36))
  declare id: string;

  @Index('catalog_product_images_catalog_idx')
  @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'catalog_items', key: 'id' }, onDelete: 'CASCADE' })
  declare catalogItemId: number;

  @Index({ name: 'catalog_product_images_request_position_unique', unique: true })
  @Column({ type: DataType.STRING(36), allowNull: false })
  declare requestId: string;

  @Index({ name: 'catalog_product_images_request_position_unique', unique: true })
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare position: number;

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare requestMainIndex: number | null;

  @Column({ type: DataType.STRING(150), allowNull: false })
  declare nombre: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare storageKey: string;

  @Column({ type: DataType.STRING(64), allowNull: false })
  declare sha256: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare createdBy: number;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare isMain: CreationOptional<boolean>;

  // Keep request receipts after removal so an upload retry cannot resurrect an image.
  @Column({ type: DataType.DATE, allowNull: true })
  declare removedAt: CreationOptional<Date | null>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
