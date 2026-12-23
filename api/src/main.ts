import 'reflect-metadata';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Application } from 'express';
import helmet from 'helmet';

import { sequelize } from './config/database.js';
import { env } from './config/env.js';
import { ensureDatabaseBootstrapped } from './database/bootstrap.js';
import { up as ensureStartedWorkOrders } from './database/migrations/039-start-work-orders-without-draft.js';
import { up as ensureFleetVehicles } from './database/migrations/040-create-fleet-vehicles.js';
import { up as ensureWorkOrderLabor } from './database/migrations/042-create-work-order-labor.js';
import { up as ensureQuotationWorkItemLinks } from './database/migrations/043-link-quotation-work-items.js';
import { up as ensureCustomerEmails } from './database/migrations/044-create-customer-emails.js';
import { up as ensureFleetRetirement } from './database/migrations/045-fleet-retirement-and-private-owner.js';
import { up as ensureUserSalesAccessAll } from './database/migrations/048-add-user-sales-access-all.js';
import { up as ensureVehiclePhotos } from './database/migrations/049-add-vehicle-photo.js';
import { up as ensureWorkshopPersonnel } from './database/migrations/050-workshop-personnel.js';
import { up as ensureWorkshopTime } from './database/migrations/051-workshop-time-requests.js';
import { up as ensureWorkOrderTeams } from './database/migrations/052-work-order-teams.js';
import { up as ensureWorkOrderQuality } from './database/migrations/053-work-order-quality.js';
import { up as ensureWorkOrderCommercialControl } from './database/migrations/054-work-order-commercial-control.js';
import { up as ensureWorkshopAlertSettings } from './database/migrations/055-workshop-alert-settings.js';
import { up as ensureWorkshopWorkingHours } from './database/migrations/056-workshop-working-hours.js';
import { up as ensureWorkshopOvertime } from './database/migrations/057-workshop-overtime.js';
import { up as ensureWorkshopTimeOperational } from './database/migrations/058-workshop-time-operational.js';
import { up as ensureWorkshopCommercialReviews } from './database/migrations/059-workshop-commercial-reviews.js';
import { up as ensureWorkshopDailyEntries } from './database/migrations/060-workshop-daily-entries.js';
import { up as ensureWorkshopDeclaredHours } from './database/migrations/061-workshop-declared-hours.js';
import { up as ensureCatalogDivisionsAndDpWorkflow } from './database/migrations/062-catalog-divisions-and-dp-workflow.js';
import { up as ensureDpTimeStage } from './database/migrations/063-dp-time-stage.js';
import { up as ensureDpConfiguration } from './database/migrations/064-dp-configuration.js';
import { up as ensureDpWorkSnapshots } from './database/migrations/065-dp-work-snapshots.js';
import { up as ensureUserSidebarLayout } from './database/migrations/075-user-sidebar-layout.js';
import { ensureRentalTables } from './database/migrations/077-rental-reservations.js';
import { up as ensureRentalContracts } from './database/migrations/078-rental-contracts.js';
import { up as ensureRentalReturns } from './database/migrations/079-rental-return-details.js';
import { up as ensureRentalConfiguration } from './database/migrations/080-rental-configuration.js';
import { up as ensureRentalQuotations } from './database/migrations/081-rental-quotations.js';
import { up as ensureRentalActs } from './database/migrations/082-rental-acts.js';
import { up as ensureRentalCategories } from './database/migrations/083-fleet-rental-categories.js';
import { up as ensureRentalCategoryPricing } from './database/migrations/084-rental-category-pricing.js';
import { up as ensureRentalContractLifecycle } from './database/migrations/085-rental-contract-lifecycle.js';
import { up as ensureRentalAgreements } from './database/migrations/086-rental-agreements.js';
import { up as ensureRentalAgreementBilling } from './database/migrations/087-rental-agreement-billing.js';
import { up as ensureRentalAgreementClients } from './database/migrations/088-rental-agreement-clients.js';
import { up as ensureRentalUf } from './database/migrations/089-rental-uf-and-reference-tariffs.js';
import { up as ensureRentalCustomers } from './database/migrations/090-rental-customers.js';
import { up as ensureCatalogAccSubcategories } from './database/migrations/091-catalog-acc-subcategories.js';
import { up as ensureRentalCategoryImages } from './database/migrations/092-rental-category-images.js';
import { up as ensureWarehouseResponsible } from './database/migrations/093-warehouse-responsible.js';
import { up as ensureCatalogProductImages } from './database/migrations/094-catalog-product-images.js';
import { up as ensureRentalStaff } from './database/migrations/095-rental-staff.js';
import { up as ensurePartDependencies } from './database/migrations/096-work-order-part-dependencies.js';
import { up as ensureTransferRequests } from './database/migrations/097-warehouse-transfer-requests.js';
import { csrfProtection } from './middlewares/csrf-protection.js';
import { errorHandler } from './middlewares/error-handler.js';
import { notFoundHandler } from './middlewares/not-found.js';
import { requestIdMiddleware } from './middlewares/request-id.js';
import { apiRouter } from './routes/index.js';
import { startCustomerEmailWorker } from './services/customer-email-worker.service.js';
import { initializeFileStorage } from './services/file-storage.service.js';
import { startRentalNoShowWorker } from './services/rental-no-show.service.js';
import { startRentalUfWorker } from './services/rental-uf.service.js';
import { startWorkshopShiftWorker } from './services/workshop-shift-worker.service.js';
import { errorDiagnostic } from './utils/error-diagnostic.js';
import { logger } from './utils/logger.js';

import type { Logger } from 'pino';

export const app: Application = express();

// 1. Request ID (debe ser el primero para trazar toda la petición)
app.use(requestIdMiddleware);

// 2. Seguridad HTTP y CORS
// Helmet con CSP configurado para permitir Service Workers (requerido para la instalación PWA).
// El SW se sirve desde el mismo origen, pero necesita que la directiva `worker-src` lo permita.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        workerSrc: ["'self'", 'blob:'],
        manifestSrc: ["'self'"],
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameSrc: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
  }),
);
app.use(
  cors({
    origin: env.CORS_ORIGIN,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-Id',
      'X-CSRF-Token',
    ],
  }),
);

// 3. Parsers de petición
app.use(cookieParser());
// The editable matrix contains all body types, pieces and positions in one version.
app.use('/api/settings/dp', express.json({ limit: '2mb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 4. Protección CSRF (Double-Submit Cookie)
app.use(csrfProtection);

// 4. Logger de peticiones HTTP
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
     const log = (res.locals.logger as Logger) ?? logger;
     const requestPath = req.path;
     log.info(
       {
         requestId: res.locals.requestId,
         method: req.method,
         path: requestPath,
         statusCode: res.statusCode,
         duration: `${duration}ms`,
       },
       `${req.method} ${requestPath} ${res.statusCode} - ${duration}ms`,
     );
  });
  next();
});

// 5. Montar rutas API
app.use('/api', apiRouter);

// 6. Servir frontend React en producción
if (env.NODE_ENV === 'production') {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const webDistPath = path.join(__dirname, '../../web/dist');

  // 6a. Service Worker: sin caché + header de scope completo
  //     Chrome requiere Service-Worker-Allowed: / para que el SW cubra toda la app.
  //     Cache-Control: no-cache evita que el navegador use un SW obsoleto.
  app.get('/sw.js', (_req, res) => {
    res.set({
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    });
    res.sendFile(path.join(webDistPath, 'sw.js'));
  });

  // 6b. Manifiesto PWA: sin caché + MIME type correcto
  //     Express 5 no registra por defecto .webmanifest; sin el MIME correcto
  //     Chrome no muestra el prompt de instalación.
  app.get('/manifest.webmanifest', (_req, res) => {
    res.set({
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.sendFile(path.join(webDistPath, 'manifest.webmanifest'));
  });

  // 6c. Resto de assets estáticos (JS, CSS, imágenes, fuentes, workbox runtime)
  app.use(
    express.static(webDistPath, {
      setHeaders(res, filePath) {
        // index.html es el único archivo sin hash y el que decide qué bundle se
        // carga. `send` ya pone `max-age=0`, pero se fija explícitamente para
        // que ninguna capa intermedia lo cachee: si queda viejo, el
        // dispositivo carga el bundle anterior hasta un hard refresh.
        if (/[\\/]index\.html$/.test(filePath)) {
          res.set('Cache-Control', 'no-cache, must-revalidate');
        } else if (/\/assets\//.test(filePath) || /workbox-/.test(filePath)) {
          // Los assets de Vite y workbox llevan hash → cacheable 1 año
          res.set('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );

  // 6e. SPA fallback: solo rutas de la aplicación, nunca archivos estáticos.
  //      Devolver index.html para un asset inexistente hace que el navegador
  //      reciba text/html donde esperaba JS o CSS y rechace el módulo: la app
  //      queda en blanco (sin scroll) y el único remedio aparente era un hard
  //      refresh. Un path con extensión es un 404, igual que /api desconocido.
  app.get('/{*splat}', (req, res, next) => {
    const lastSegment = req.path.split('/').pop() ?? '';
    if (lastSegment.includes('.') || /^\/api(\/|$)/.test(req.path)) {
      next();
      return;
    }
    res.set('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(path.join(webDistPath, 'index.html'));
  });
}

// 7. Manejo de 404 y errores globales
app.use(notFoundHandler);
app.use(errorHandler);

// Iniciar servidor y base de datos cuando no esté en modo test
if (env.NODE_ENV !== 'test') {
  sequelize
    .authenticate()
    .then(async () => {
      logger.info('Conexión a base de datos MySQL establecida correctamente.');
      await ensureUserSalesAccessAll(sequelize.getQueryInterface());
      await ensureUserSidebarLayout(sequelize.getQueryInterface());
      await ensureStartedWorkOrders(sequelize.getQueryInterface());
      await ensureFleetVehicles(sequelize.getQueryInterface());
      await ensureVehiclePhotos(sequelize.getQueryInterface());
      await ensureFleetRetirement(sequelize.getQueryInterface());
      await ensureWorkOrderLabor(sequelize.getQueryInterface());
      await ensureQuotationWorkItemLinks(sequelize.getQueryInterface());
  await ensureCustomerEmails(sequelize.getQueryInterface());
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
      await ensureDpTimeStage(sequelize.getQueryInterface());
      await ensureDpConfiguration(sequelize.getQueryInterface());
      await ensureDpWorkSnapshots(sequelize.getQueryInterface());
      await ensureRentalTables(sequelize.getQueryInterface());
      await ensureRentalQuotations(sequelize.getQueryInterface());
      await ensureRentalConfiguration(sequelize.getQueryInterface());
      await ensureRentalCategories(sequelize.getQueryInterface());
      await ensureRentalCategoryPricing(sequelize.getQueryInterface());
      await ensureRentalContracts(sequelize.getQueryInterface());
      await ensureRentalReturns(sequelize.getQueryInterface());
      await ensureRentalActs(sequelize.getQueryInterface());
      await ensureRentalContractLifecycle(sequelize.getQueryInterface());
      await ensureRentalAgreements(sequelize.getQueryInterface());
      await ensureRentalAgreementBilling(sequelize.getQueryInterface());
      await ensureRentalAgreementClients(sequelize.getQueryInterface());
      await ensureRentalCustomers(sequelize.getQueryInterface());
      await ensureRentalCategoryImages(sequelize.getQueryInterface());
      await ensureCatalogAccSubcategories(sequelize.getQueryInterface());
      await ensureWarehouseResponsible(sequelize.getQueryInterface());
      await ensureCatalogProductImages(sequelize.getQueryInterface());
      await ensureRentalStaff(sequelize.getQueryInterface());
      await ensurePartDependencies(sequelize.getQueryInterface());
      await ensureTransferRequests(sequelize.getQueryInterface());
      await ensureRentalUf(sequelize.getQueryInterface());
      try {
        await sequelize.sync({ alter: true });
        logger.info('Modelos sincronizados con la base de datos (alter: true).');
      } catch (syncErr) {
        logger.warn({ syncErr }, `Aviso: sync alter parcial, asegurando tablas base: ${errorDiagnostic(syncErr)}`);
        await sequelize.sync({ alter: false });
      }
      await ensureDatabaseBootstrapped();
      // sync alter cannot model a generated uniqueness column; restore that invariant.
      await ensureWorkshopPersonnel(sequelize.getQueryInterface());
      const stopShiftWorker = startWorkshopShiftWorker();
      process.once('SIGTERM', stopShiftWorker);
      process.once('SIGINT', stopShiftWorker);
      const stopEmailWorker = startCustomerEmailWorker();
      process.once('SIGTERM', stopEmailWorker);
      process.once('SIGINT', stopEmailWorker);
      const stopRentalNoShows = startRentalNoShowWorker();
      process.once('SIGTERM', stopRentalNoShows);
      process.once('SIGINT', stopRentalNoShows);
      const stopRentalUf = startRentalUfWorker();
      process.once('SIGTERM', stopRentalUf);
      process.once('SIGINT', stopRentalUf);
    })
    .catch((err: unknown) => {
      logger.warn(
        { err },
        `Aviso: Inicialización de MySQL incompleta (modo desacoplado): ${errorDiagnostic(err)}`,
      );
    });

  void initializeFileStorage().then(() => {
    app.listen(env.PORT, () => {
      logger.info(`Servidor API UNITHOR escuchando en http://localhost:${env.PORT}`);
    });
  }).catch(() => {
    logger.fatal('No se inicia la API: revisa la configuracion y el acceso al almacenamiento');
    process.exit(1);
  });
}

export default app;
