import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import type { RentalActFields, RentalActSnapshot, RentalActStage } from '@unithor/shared';
import type { CreationOptional, InferAttributes, InferCreationAttributes } from 'sequelize';

const reservationColumn = {
  type: DataType.INTEGER, allowNull: false,
  references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT',
};

@Table({ tableName: 'rental_acts', timestamps: true, underscored: true })
export class RentalAct extends Model<InferAttributes<RentalAct>, InferCreationAttributes<RentalAct>> {
  @PrimaryKey
  @Column(reservationColumn)
  declare reservationId: number;

  @PrimaryKey
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare stage: RentalActStage;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({ type: DataType.STRING(16), allowNull: false })
  declare estado: 'pendiente' | 'confirmada';

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalAct): RentalActFields {
      const value = this.getDataValue('campos');
      return typeof value === 'string' ? JSON.parse(value) as RentalActFields : value;
    },
  })
  declare campos: RentalActFields;

  @Column({
    type: DataType.JSON, allowNull: false,
    get(this: RentalAct): number[] {
      const value = this.getDataValue('expectedPhotoSlots');
      return typeof value === 'string' ? JSON.parse(value) as number[] : value;
    },
  })
  declare expectedPhotoSlots: number[];

  @Column({
    type: DataType.JSON, allowNull: true,
    get(this: RentalAct): RentalActSnapshot | null {
      const value = this.getDataValue('snapshot');
      return typeof value === 'string' ? JSON.parse(value) as RentalActSnapshot : value ?? null;
    },
  })
  declare snapshot: RentalActSnapshot | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare confirmedAt: Date | null;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT' })
  declare confirmedBy: number | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare signedAt: Date | null;

  @Column({ type: DataType.STRING(180), allowNull: true })
  declare signerName: string | null;

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare signatureStorageKey: string | null;

  @Column({ type: DataType.STRING(64), allowNull: true })
  declare signatureSha256: string | null;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' })
  declare updatedBy: number | null;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

@Table({ tableName: 'rental_act_photos', timestamps: true, underscored: true })
export class RentalActPhoto extends Model<InferAttributes<RentalActPhoto>, InferCreationAttributes<RentalActPhoto>> {
  @PrimaryKey
  @Column(reservationColumn)
  declare reservationId: number;

  @PrimaryKey
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare stage: RentalActStage;

  @PrimaryKey
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare slot: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare revision: number;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare storageKey: string;

  @Column({ type: DataType.STRING(80), allowNull: false })
  declare mimeType: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare sizeBytes: number;

  @Column({ type: DataType.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' })
  declare uploadedBy: number | null;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
