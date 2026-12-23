import { createDefaultRentalConfiguration } from '@unithor/shared';
import { beforeAll } from 'vitest';

import { sequelize } from '../config/database.js';
import {
  ensureFleetPermissions,
  ensureImportPermissions,
  ensurePurchasePermissions,
} from '../database/bootstrap.js';
import { up as ensureQuotationCommercial } from '../database/migrations/038-quotation-commercial-conditions.js';
import { up as ensureStartedWorkOrders } from '../database/migrations/039-start-work-orders-without-draft.js';
import { up as ensureFleetVehicles } from '../database/migrations/040-create-fleet-vehicles.js';
import { up as ensurePurchases } from '../database/migrations/041-create-purchases.js';
import { up as ensureWorkOrderLabor } from '../database/migrations/042-create-work-order-labor.js';
import { up as ensureQuotationWorkItemLinks } from '../database/migrations/043-link-quotation-work-items.js';
import { up as ensureCustomerEmails } from '../database/migrations/044-create-customer-emails.js';
import { up as ensureFleetRetirement } from '../database/migrations/045-fleet-retirement-and-private-owner.js';
import { up as ensureSalesAccessGrants } from '../database/migrations/046-create-sales-access-grants.js';
import { up as ensureNotificationAccessShared } from '../database/migrations/047-add-notification-access-shared.js';
import { up as ensureUserSalesAccessAll } from '../database/migrations/048-add-user-sales-access-all.js';
import { up as ensureVehiclePhotos } from '../database/migrations/049-add-vehicle-photo.js';
import { up as ensureWorkshopPersonnel } from '../database/migrations/050-workshop-personnel.js';
import { up as ensureWorkshopTime } from '../database/migrations/051-workshop-time-requests.js';
import { up as ensureWorkOrderTeams } from '../database/migrations/052-work-order-teams.js';
import { up as ensureWorkOrderQuality } from '../database/migrations/053-work-order-quality.js';
import { up as ensureWorkOrderCommercialControl } from '../database/migrations/054-work-order-commercial-control.js';
import { up as ensureWorkshopAlertSettings } from '../database/migrations/055-workshop-alert-settings.js';
import { up as ensureWorkshopWorkingHours } from '../database/migrations/056-workshop-working-hours.js';
import { up as ensureWorkshopOvertime } from '../database/migrations/057-workshop-overtime.js';
import { up as ensureWorkshopTimeOperational } from '../database/migrations/058-workshop-time-operational.js';
import { up as ensureWorkshopCommercialReviews } from '../database/migrations/059-workshop-commercial-reviews.js';
import { up as ensureWorkshopDailyEntries } from '../database/migrations/060-workshop-daily-entries.js';
import { up as ensureWorkshopDeclaredHours } from '../database/migrations/061-workshop-declared-hours.js';
import { up as ensureCatalogDivisionsAndDpWorkflow } from '../database/migrations/062-catalog-divisions-and-dp-workflow.js';
import { up as ensureDpTimeStage } from '../database/migrations/063-dp-time-stage.js';
import { up as ensureDpConfiguration } from '../database/migrations/064-dp-configuration.js';
import { up as ensureDpWorkSnapshots } from '../database/migrations/065-dp-work-snapshots.js';
import { up as ensureVehicleDpClassification } from '../database/migrations/066-vehicle-dp-classification.js';
import { up as ensureQuotationDpVehicleContext } from '../database/migrations/067-quotation-dp-vehicle-context.js';
import { up as ensurePurchasesExpress } from '../database/migrations/068-purchases-express.js';
import { up as ensureExpressStockReturns } from '../database/migrations/069-express-stock-returns-and-late-expenses.js';
import { up as ensureExpressPurchaseLineOrders } from '../database/migrations/070-express-purchase-line-orders.js';
import { up as ensureExpressPurchaseDestinations } from '../database/migrations/071-express-purchase-destinations.js';
import { up as ensureQuotationPhoto } from '../database/migrations/072-quotation-photo.js';
import { up as ensureQuotationPhotos } from '../database/migrations/073-quotation-photos.js';
import { up as ensureQuotationOrigin } from '../database/migrations/074-quotation-origin.js';
import { up as ensureUserSidebarLayout } from '../database/migrations/075-user-sidebar-layout.js';
import { up as ensureRentalReservations } from '../database/migrations/077-rental-reservations.js';
import { up as ensureRentalContracts } from '../database/migrations/078-rental-contracts.js';
import { up as ensureRentalReturns } from '../database/migrations/079-rental-return-details.js';
import { up as ensureRentalConfiguration } from '../database/migrations/080-rental-configuration.js';
import { up as ensureRentalQuotations } from '../database/migrations/081-rental-quotations.js';
import { up as ensureRentalActs } from '../database/migrations/082-rental-acts.js';
import { up as ensureRentalCategories } from '../database/migrations/083-fleet-rental-categories.js';
import { up as ensureRentalCategoryPricing } from '../database/migrations/084-rental-category-pricing.js';
import { up as ensureRentalContractLifecycle } from '../database/migrations/085-rental-contract-lifecycle.js';
import { up as ensureRentalAgreements } from '../database/migrations/086-rental-agreements.js';
import { up as ensureRentalAgreementBilling } from '../database/migrations/087-rental-agreement-billing.js';
import { up as ensureRentalAgreementClients } from '../database/migrations/088-rental-agreement-clients.js';
import { up as ensureRentalCustomers } from '../database/migrations/090-rental-customers.js';
import { up as ensureCatalogAccSubcategories } from '../database/migrations/091-catalog-acc-subcategories.js';
import { up as ensureRentalCategoryImages } from '../database/migrations/092-rental-category-images.js';
import { up as ensureWarehouseResponsible } from '../database/migrations/093-warehouse-responsible.js';
import { up as ensureCatalogProductImages } from '../database/migrations/094-catalog-product-images.js';
import { up as ensureRentalStaff } from '../database/migrations/095-rental-staff.js';
import { up as ensurePartDependencies } from '../database/migrations/096-work-order-part-dependencies.js';
import { up as ensureTransferRequests } from '../database/migrations/097-warehouse-transfer-requests.js';

/**
 * Vacia las tablas transaccionales antes de cada archivo de test.
 *
 * La suite ya corre en serie (`vitest run --no-file-parallelism`), asi que esto
 * no pisa el trabajo de otro archivo: solo evita que un test vea las filas que
 * dejo el anterior. Ese era el fallo de commercial-report, que asumia que su
 * cotizacion era la primera fila del informe y en realidad encontraba una
 * COT-2026-0001 sembrada por otro archivo.
 *
 * La linea base NO se toca, y eso es lo que hace seguro a este archivo:
 * users, roles, permissions, role_permissions y company_settings (001-004);
 * catalog_items, clients y vehicles (005-006); warehouses (007); y
 * stock_balances, que se deriva de esas. Un truncate que las vaciaba dejaba la
 * suite en rojo sin cambiar una linea de codigo.
 */
const TRANSIENT = [
  'catalog_product_images',
  'rental_category_images',
  'work_order_dp_stages',
  'workshop_commercial_reviews',
  'workshop_alert_settings',
  'work_order_quality_reviews',
  'work_order_item_assignments',
  'workshop_time_requests',
  'workshop_schedule_exceptions',
  'workshop_schedules',
  'worker_specialties',
  'specialty_rates',
  'specialties',
  'customer_emails',
  'work_order_observation_files',
  'work_order_observations',
  'work_order_price_suggestions',
  'work_order_item_progress_events',
  'work_order_item_sessions',
  'purchase_items',
  'purchases',
  'suppliers',
  'fleet_document_versions',
  'fleet_documents',
  'rental_documents',
  'rental_contract_events',
  'rental_agreement_billing_payments',
  'rental_agreement_billing_periods',
  'rental_agreement_decisions',
  'rental_agreement_documents',
  'rental_agreements',
  'rental_agreement_clients',
  'rental_contract_payments',
  'rental_contract_charges',
  'rental_act_photos',
  'rental_acts',
  'rental_resources',
  'rental_contracts',
  'rental_quotations',
  'rental_customers',
  'rental_reservations',
  'rental_tariffs',
  'fleet_vehicles',
  'work_order_inspection_photos',
  'work_order_inspections',
  'work_order_events',
  'work_order_items',
  'warehouse_transfer_requests',
  'work_order_requests',
  'work_order_progress_reports',
  'work_order_deliveries',
  'work_orders',
  'quotation_items',
  'quotations',
  'payments',
  'stock_movements',
  'cash_movements',
  'daily_cash_closures',
  'notifications',
  'sales_access_grants',
  'refresh_tokens',
];

beforeAll(async () => {
  if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Las pruebas requieren unithor_test');
  await ensureUserSidebarLayout(sequelize.getQueryInterface());
  await ensureQuotationCommercial(sequelize.getQueryInterface());
  await ensureStartedWorkOrders(sequelize.getQueryInterface());
  await ensureFleetVehicles(sequelize.getQueryInterface());
  await ensureVehiclePhotos(sequelize.getQueryInterface());
  await ensureFleetRetirement(sequelize.getQueryInterface());
  await ensurePurchases(sequelize.getQueryInterface());
  await ensureWorkOrderLabor(sequelize.getQueryInterface());
  await ensureQuotationWorkItemLinks(sequelize.getQueryInterface());
  await ensureCustomerEmails(sequelize.getQueryInterface());
  await ensureSalesAccessGrants(sequelize.getQueryInterface());
  await ensureNotificationAccessShared(sequelize.getQueryInterface());
  await ensureUserSalesAccessAll(sequelize.getQueryInterface());
  await ensureWorkshopPersonnel(sequelize.getQueryInterface());
  await ensureWorkshopTime(sequelize.getQueryInterface());
  await ensureWorkOrderTeams(sequelize.getQueryInterface());
  await ensureWorkOrderQuality(sequelize.getQueryInterface());
  await ensureWorkOrderCommercialControl(sequelize.getQueryInterface());
  await ensureWorkshopAlertSettings(sequelize.getQueryInterface());
  await ensureWorkshopWorkingHours(sequelize.getQueryInterface());
  await ensureWorkshopOvertime(sequelize.getQueryInterface());
  await ensureWorkshopTimeOperational(sequelize.getQueryInterface());
  await ensureWorkshopCommercialReviews(sequelize.getQueryInterface());
  await ensureWorkshopDailyEntries(sequelize.getQueryInterface());
  await ensureWorkshopDeclaredHours(sequelize.getQueryInterface());
  await ensureCatalogDivisionsAndDpWorkflow(sequelize.getQueryInterface());
  await ensureCatalogAccSubcategories(sequelize.getQueryInterface());
  await ensureDpTimeStage(sequelize.getQueryInterface());
  await ensureDpConfiguration(sequelize.getQueryInterface());
  await ensureDpWorkSnapshots(sequelize.getQueryInterface());
  await ensureVehicleDpClassification(sequelize.getQueryInterface());
  await ensureQuotationDpVehicleContext(sequelize.getQueryInterface());
  await ensurePurchasesExpress(sequelize.getQueryInterface());
  await ensureExpressStockReturns(sequelize.getQueryInterface());
  await ensureExpressPurchaseLineOrders(sequelize.getQueryInterface());
  await ensureExpressPurchaseDestinations(sequelize.getQueryInterface());
  await ensureQuotationPhoto(sequelize.getQueryInterface());
  await ensureQuotationPhotos(sequelize.getQueryInterface());
  await ensureQuotationOrigin(sequelize.getQueryInterface());
  await ensureRentalReservations(sequelize.getQueryInterface());
  await ensureRentalQuotations(sequelize.getQueryInterface());
  await ensureRentalActs(sequelize.getQueryInterface());
  await ensureRentalContracts(sequelize.getQueryInterface());
  await ensureRentalReturns(sequelize.getQueryInterface());
  await ensureRentalConfiguration(sequelize.getQueryInterface());
  await ensureRentalCategoryImages(sequelize.getQueryInterface());
  await ensureWarehouseResponsible(sequelize.getQueryInterface());
  await ensureCatalogProductImages(sequelize.getQueryInterface());
  await ensureRentalStaff(sequelize.getQueryInterface());
  await ensurePartDependencies(sequelize.getQueryInterface());
  await ensureTransferRequests(sequelize.getQueryInterface());
  await ensureRentalCategories(sequelize.getQueryInterface());
  await ensureRentalCategoryPricing(sequelize.getQueryInterface());
  await ensureRentalContractLifecycle(sequelize.getQueryInterface());
  await ensureRentalAgreements(sequelize.getQueryInterface());
  await ensureRentalAgreementBilling(sequelize.getQueryInterface());
  await ensureRentalAgreementClients(sequelize.getQueryInterface());
  await ensureRentalCustomers(sequelize.getQueryInterface());
  await sequelize.query(
    'UPDATE rental_configurations SET revision = 1, configuration = :configuration, updated_by = NULL, updated_at = NOW() WHERE id = 1',
    { replacements: { configuration: JSON.stringify(createDefaultRentalConfiguration()) } },
  );
  await ensureFleetPermissions();
  await ensurePurchasePermissions();
  await ensureImportPermissions();
  await sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of TRANSIENT) {
      await sequelize.query(`TRUNCATE TABLE \`${table}\``);
    }
  } finally {
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  }
});
