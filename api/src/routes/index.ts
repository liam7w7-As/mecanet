import { Router } from 'express';

import { authRouter } from './auth.routes.js';
import { catalogRouter } from './catalog.routes.js';
import { clientRouter } from './client.routes.js';
import { customerEmailRouter } from './customer-email.routes.js';
import { dashboardRouter } from './dashboard.routes.js';
import { financeRouter } from './finance.routes.js';
import { fleetVehicleRouter } from './fleet-vehicle.routes.js';
import { healthRouter } from './health.js';
import { listExportRouter } from './list-export.routes.js';
import { notificationRouter } from './notification.routes.js';
import { paymentRouter } from './payment.routes.js';
import { permissionRouter } from './permission.routes.js';
import { purchaseRouter, supplierRouter } from './purchase.routes.js';
import { quotationRouter } from './quotation.routes.js';
import { financeRentalRouter, rentalRouter } from './rental.routes.js';
import { rentalAgreementRouter } from './rental-agreement.routes.js';
import { rentalAgreementBillingRouter } from './rental-agreement-billing.routes.js';
import { reportRouter } from './report.routes.js';
import { searchRouter } from './search.routes.js';
import { settingsRouter } from './settings.routes.js';
import { userRouter } from './user.routes.js';
import { vehicleRouter } from './vehicle.routes.js';
import { warehouseRouter } from './warehouse.routes.js';
import { workOrderRouter } from './work-order.routes.js';
import { workshopCostReportRouter } from './workshop-cost-report.routes.js';
import { workshopPersonnelRouter } from './workshop-personnel.routes.js';
import { workshopTimeRouter } from './workshop-time.routes.js';

export const apiRouter = Router();
apiRouter.use('/customer-emails', customerEmailRouter);

// Health check endpoint (/api/health)
apiRouter.use(healthRouter);

// Módulo de autenticación (/api/auth)
apiRouter.use('/auth', authRouter);

// Resumen analítico del panel principal (/api/dashboard)
apiRouter.use('/dashboard', dashboardRouter);

// Panel de Finanzas y Contabilidad (/api/finance)
apiRouter.use('/finance/rental-deposits', financeRentalRouter);
apiRouter.use('/finance', financeRouter);
apiRouter.use('/rent-a-car', rentalAgreementBillingRouter, rentalAgreementRouter);
apiRouter.use('/rent-a-car', rentalRouter);

// Notificaciones personales por rol (/api/notifications)
apiRouter.use('/notifications', notificationRouter);

// Configuración de la empresa e identidad (/api/settings)
apiRouter.use('/settings', settingsRouter);

// Módulo de usuarios (/api/users)
apiRouter.use('/users', userRouter);

// Módulo de roles y permisos (/api/roles, /api/permissions)
apiRouter.use(permissionRouter);

// Módulo de clientes (/api/clients)
apiRouter.use('/clients', clientRouter);

// Módulo de vehículos (/api/vehicles)
apiRouter.use('/vehicles', vehicleRouter);

// Vehículos de flota interna (/api/fleet-vehicles)
apiRouter.use('/fleet-vehicles', fleetVehicleRouter);

// Búsqueda rápida (/api/search)
apiRouter.use('/search', searchRouter);

// Órdenes de trabajo (/api/work-orders)
apiRouter.use('/work-orders', workOrderRouter);

// Cotizaciones (/api/quotations)
apiRouter.use('/quotations', quotationRouter);

// Pagos (/api/payments)
apiRouter.use('/payments', paymentRouter);

// Reportes comerciales (/api/reports)
apiRouter.use('/reports', reportRouter);
apiRouter.use('/reports/workshop-costs', workshopCostReportRouter);
apiRouter.use('/exports', listExportRouter);

// Catálogo unificado de taller (/api/catalog)
apiRouter.use('/catalog', catalogRouter);

// Almacenes y movimientos de stock (/api/warehouses)
apiRouter.use('/warehouses', warehouseRouter);

// Compras con comprobante y proveedores (/api/purchases, /api/suppliers)
apiRouter.use('/purchases', purchaseRouter);
apiRouter.use('/suppliers', supplierRouter);

apiRouter.use('/workshop-personnel', workshopPersonnelRouter);
apiRouter.use('/workshop-time', workshopTimeRouter);
