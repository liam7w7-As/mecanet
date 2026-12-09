import { AutoIncrement, BelongsTo, Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

import { Client } from './Client.js';

import type { CreationOptional, InferAttributes, InferCreationAttributes, NonAttribute } from 'sequelize';

export type RentalAgreementState = 'pendiente_finanzas' | 'pendiente_admin' | 'aprobado' | 'rechazado' | 'revocado';
export type RentalAgreementStage = 'finanzas' | 'admin';
export type RentalAgreementDecisionKind = 'aprobar' | 'rechazar' | 'revocar';

const company = {
  type: DataType.INTEGER, allowNull: false,
  references: { model: 'clients', key: 'id' }, onDelete: 'RESTRICT',
};
const agreement = {
  type: DataType.INTEGER, allowNull: false,
  references: { model: 'rental_agreements', key: 'client_id' }, onDelete: 'RESTRICT',
};
const actor = {
  type: DataType.INTEGER, allowNull: false,
  references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT',
};
const approvalActor = { ...actor, allowNull: true };

@Table({ tableName: 'rental_agreements', underscored: true, timestamps: true })
export class RentalAgreement extends Model<InferAttributes<RentalAgreement>, InferCreationAttributes<RentalAgreement>> {
  @PrimaryKey
  @Column(company)
  declare clientId: number;

  @BelongsTo(() => Client, { foreignKey: 'clientId', onDelete: 'RESTRICT' })
  declare client?: NonAttribute<Client>;

  @Column({ type: DataType.STRING(24), allowNull: false, defaultValue: 'pendiente_finanzas' })
  declare estado: CreationOptional<RentalAgreementState>;

  @Column(actor)
  declare registeredBy: number;

  @Column(approvalActor)
  declare financeApprovedBy: number | null;

  @Column(approvalActor)
  declare adminApprovedBy: number | null;

  @Column(DataType.DATE)
  declare approvedAt: Date | null;
}

@Table({ tableName: 'rental_agreement_decisions', underscored: true, timestamps: true, updatedAt: false })
export class RentalAgreementDecision extends Model<InferAttributes<RentalAgreementDecision>, InferCreationAttributes<RentalAgreementDecision>> {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: CreationOptional<number>;

  @Column(agreement)
  declare clientId: number;

  @Column({ type: DataType.STRING(16), allowNull: false })
  declare etapa: RentalAgreementStage;

  @Column({ type: DataType.STRING(16), allowNull: false })
  declare decision: RentalAgreementDecisionKind;

  @Column(DataType.STRING(500))
  declare motivo: string | null;

  @Column(actor)
  declare actorId: number;

  declare createdAt: CreationOptional<Date>;
}

@Table({ tableName: 'rental_agreement_documents', underscored: true, timestamps: true, updatedAt: false })
export class RentalAgreementDocument extends Model<InferAttributes<RentalAgreementDocument>, InferCreationAttributes<RentalAgreementDocument>> {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: CreationOptional<number>;

  @Column(agreement)
  declare clientId: number;

  @Column({ type: DataType.STRING(180), allowNull: false })
  declare nombre: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare storageKey: string;

  @Column({ type: DataType.STRING(80), allowNull: false })
  declare mimeType: string;

  @Column(actor)
  declare uploadedBy: number;
}

export const rentalAgreementModels = [RentalAgreement, RentalAgreementDecision, RentalAgreementDocument];
