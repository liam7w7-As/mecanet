import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { RentalContractFields, RentalContractSignedSnapshot, RentalContractState, RentalDocumentType } from '@unithor/shared';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

const reservationColumn = {
  type: DataType.INTEGER, allowNull: false,
  references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT',
};

@Table({ tableName: 'rental_contracts', timestamps: true, underscored: true })
export class RentalContract extends Model<InferAttributes<RentalContract>, InferCreationAttributes<RentalContract>> {
  @PrimaryKey
  @Column(reservationColumn)
  declare reservationId: number;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalContract): RentalContractFields {
      const value = this.getDataValue('campos');
      return typeof value === 'string' ? JSON.parse(value) as RentalContractFields : value;
    },
  })
  declare campos: RentalContractFields;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare updatedBy: number;

  @Column({ type: DataType.STRING(24), allowNull: false, defaultValue: 'borrador' })
  declare estado: CreationOptional<RentalContractState>;
  @Column({ type: DataType.STRING(16), allowNull: false, defaultValue: 'normal' })
  declare tipo: CreationOptional<'normal' | 'convenio'>;
  @Column({ type: DataType.STRING(16), allowNull: false, defaultValue: 'pendiente' })
  declare garantiaEstado: CreationOptional<'pendiente' | 'retenida' | 'liberada'>;
  @Column({ type: DataType.DATE, allowNull: true })
  declare garantiaRetenidaAt: CreationOptional<Date | null>;
  @Column({ type: DataType.DATE, allowNull: true })
  declare garantiaLiberadaAt: CreationOptional<Date | null>;
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare garantiaRetenidaPor: CreationOptional<number | null>;
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare garantiaLiberadaPor: CreationOptional<number | null>;
  @Column({ type: DataType.STRING(100), allowNull: true })
  declare garantiaLiberacionReferencia: CreationOptional<string | null>;
  @Column({ type: DataType.DATE, allowNull: true })
  declare signedAt: CreationOptional<Date | null>;
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare signedBy: CreationOptional<number | null>;
  @Column({ type: DataType.STRING(255), allowNull: true })
  declare signatureStorageKey: CreationOptional<string | null>;
  @Column({ type: DataType.STRING(64), allowNull: true })
  declare signatureSha256: CreationOptional<string | null>;
  @Column({ type: DataType.JSON, allowNull: true, get(this: RentalContract): RentalContractSignedSnapshot | null {
    const raw = this.getDataValue('signedSnapshot'); return typeof raw === 'string' ? JSON.parse(raw) as RentalContractSignedSnapshot : raw ?? null;
  } })
  declare signedSnapshot: CreationOptional<RentalContractSignedSnapshot | null>;

  declare updatedAt: CreationOptional<Date>;
}

@Table({ tableName: 'rental_documents', timestamps: true, underscored: true })
export class RentalDocument extends Model<InferAttributes<RentalDocument>, InferCreationAttributes<RentalDocument>> {
  @PrimaryKey
  @Column(reservationColumn)
  declare reservationId: number;

  @PrimaryKey
  @Column({ type: DataType.STRING(24), allowNull: false })
  declare tipo: RentalDocumentType;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare storageKey: string;

  @Column({ type: DataType.STRING(80), allowNull: false })
  declare mimeType: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare sizeBytes: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare uploadedBy: number;

  declare updatedAt: CreationOptional<Date>;
}
