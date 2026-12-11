import { Navigate, Route, Routes, useParams } from 'react-router-dom';

import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './components/layout/ProtectedRoute';
import PublicRoute from './components/layout/PublicRoute';
import RentalAgreementsPanel from './components/rentals/RentalAgreementsPanel';
import { APP_ROUTES } from './lib/route-access';
import { getSessionHomePath } from './lib/session-navigation';
import { getWorkOrderManagementPath } from './lib/work-order-management';
import LoginPage from './pages/auth/LoginPage';
import CatalogPage from './pages/catalog/CatalogPage';
import ClientsPage from './pages/clients/ClientsPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import FinancePage from './pages/finance/FinancePage';
import ForbiddenPage from './pages/ForbiddenPage';
import NotFoundPage from './pages/NotFoundPage';
import PurchaseDetailPage from './pages/purchases/PurchaseDetailPage';
import PurchasesExpressPage from './pages/purchases/PurchasesExpressPage';
import PurchasesPage from './pages/purchases/PurchasesPage';
import QuotationCreatePage from './pages/quotations/QuotationCreatePage';
import QuotationDetailPage from './pages/quotations/QuotationDetailPage';
import QuotationDpCreatePage from './pages/quotations/QuotationDpCreatePage';
import QuotationsPage from './pages/quotations/QuotationsPage';
import RentACarPage from './pages/rentals/RentACarPage';
import RentalQuotationEditorPage from './pages/rentals/RentalQuotationEditorPage';
import RentalQuotationsPage from './pages/rentals/RentalQuotationsPage';
import ReportsPage from './pages/reports/ReportsPage';
import SettingsPage from './pages/settings/SettingsPage';
import SidebarSettingsPage from './pages/settings/SidebarSettingsPage';
import UsersPage from './pages/users/UsersPage';
import VehicleDetailPage from './pages/vehicles/VehicleDetailPage';
import VehiclesPage from './pages/vehicles/VehiclesPage';
import WarehousesPage from './pages/warehouses/WarehousesPage';
import MyWorkOrdersPage from './pages/work-orders/MyWorkOrdersPage';
import WorkOrderCreatePage from './pages/work-orders/WorkOrderCreatePage';
import WorkOrderDetailPage from './pages/work-orders/WorkOrderDetailPage';
import WorkOrdersPage from './pages/work-orders/WorkOrdersPage';
import WorkshopDailyReportPage from './pages/work-orders/WorkshopDailyReportPage';
import WorkshopJournalPage from './pages/work-orders/WorkshopJournalPage';
import { useAuthStore } from './stores/auth.store';

const HomeRedirect = () => {
  const user = useAuthStore((state) => state.user);
  return <Navigate to={getSessionHomePath(user)} replace />;
};

const DashboardEntry = () => {
  const user = useAuthStore((state) => state.user);
  return user?.role === 'mecanico' ? <HomeRedirect /> : <DashboardPage />;
};

// Keep saved links and earlier notifications working without a second work screen.
const LegacyWorksheetRedirect = () => {
  const { id } = useParams();
  const role = useAuthStore((state) => state.user?.role);
  return <Navigate to={getWorkOrderManagementPath(Number(id), role)} replace />;
};

export const App = () => (
  <Routes>
    <Route element={<PublicRoute />}>
      <Route path="/login" element={<LoginPage />} />
    </Route>

    <Route element={<ProtectedRoute />}>
      <Route element={<AppLayout />}>
        <Route index element={<HomeRedirect />} />
        <Route
          path={APP_ROUTES.dashboard.path}
          element={
            <ProtectedRoute access={APP_ROUTES.dashboard}>
              <DashboardEntry />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.workOrders.path}
          element={
            <ProtectedRoute access={APP_ROUTES.workOrders}>
              <WorkOrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.workOrderCreate.path}
          element={
            <ProtectedRoute access={APP_ROUTES.workOrderCreate}>
              <WorkOrderCreatePage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.myWorkOrders.path}
          element={
            <ProtectedRoute access={APP_ROUTES.myWorkOrders}>
              <MyWorkOrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.dailyReport.path}
          element={
            <ProtectedRoute access={APP_ROUTES.dailyReport}>
              <WorkshopDailyReportPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.workshopJournal.path}
          element={
            <ProtectedRoute access={APP_ROUTES.workshopJournal}>
              <WorkshopJournalPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.worksheet.path}
          element={
            <ProtectedRoute access={APP_ROUTES.worksheet}>
              <LegacyWorksheetRedirect />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.workOrderDetail.path}
          element={
            <ProtectedRoute access={APP_ROUTES.workOrderDetail}>
              <WorkOrderDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.quotations.path}
          element={
            <ProtectedRoute access={APP_ROUTES.quotations}>
              <QuotationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.quotationsDp.path}
          element={
            <ProtectedRoute access={APP_ROUTES.quotationsDp}>
              <QuotationsPage key="dp" origin="dp" />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.quotationCreate.path}
          element={
            <ProtectedRoute access={APP_ROUTES.quotationCreate}>
              <QuotationCreatePage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.quotationDpCreate.path}
          element={
            <ProtectedRoute access={APP_ROUTES.quotationDpCreate}>
              <QuotationDpCreatePage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.quotationConvert.path}
          element={
            <ProtectedRoute access={APP_ROUTES.quotationConvert}>
              <WorkOrderCreatePage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.quotationDetail.path}
          element={
            <ProtectedRoute access={APP_ROUTES.quotationDetail}>
              <QuotationDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.purchases.path}
          element={
            <ProtectedRoute access={APP_ROUTES.purchases}>
              <PurchasesExpressPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.purchaseCreate.path}
          element={
            <ProtectedRoute access={APP_ROUTES.purchaseCreate}>
              <PurchasesExpressPage initiallyOpen />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.purchaseHistory.path}
          element={
            <ProtectedRoute access={APP_ROUTES.purchaseHistory}>
              <PurchasesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.purchaseDetail.path}
          element={
            <ProtectedRoute access={APP_ROUTES.purchaseDetail}>
              <PurchaseDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.finance.path}
          element={
            <ProtectedRoute access={APP_ROUTES.finance}>
              <FinancePage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.rentACarQuotations.path}
          element={
            <ProtectedRoute access={APP_ROUTES.rentACarQuotations}>
              <RentalQuotationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.rentACarQuotationNew.path}
          element={
            <ProtectedRoute access={APP_ROUTES.rentACarQuotationNew}>
              <RentalQuotationEditorPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.rentACarQuotationEdit.path}
          element={
            <ProtectedRoute access={APP_ROUTES.rentACarQuotationEdit}>
              <RentalQuotationEditorPage />
            </ProtectedRoute>
          }
        />
        {[
          APP_ROUTES.rentACar,
          APP_ROUTES.rentACarVehicles,
          APP_ROUTES.rentACarContracts,
          APP_ROUTES.rentACarTariffs,
          APP_ROUTES.rentACarDocuments,
          APP_ROUTES.rentACarCalendar,
          APP_ROUTES.rentACarSettings,
        ].map((access) => (
          <Route key={access.path} path={access.path} element={
            <ProtectedRoute access={access}>
              <RentACarPage />
            </ProtectedRoute>
          } />
        ))}
        <Route path={APP_ROUTES.rentACarAgreements.path} element={
          <ProtectedRoute access={APP_ROUTES.rentACarAgreements}>
            <RentalAgreementsPanel />
          </ProtectedRoute>
        } />
        <Route
          path={APP_ROUTES.reports.path}
          element={
            <ProtectedRoute access={APP_ROUTES.reports}>
              <ReportsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.clients.path}
          element={
            <ProtectedRoute access={APP_ROUTES.clients}>
              <ClientsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.vehicles.path}
          element={
            <ProtectedRoute access={APP_ROUTES.vehicles}>
              <VehiclesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.vehicleDetail.path}
          element={
            <ProtectedRoute access={APP_ROUTES.vehicleDetail}>
              <VehicleDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.catalog.path}
          element={
            <ProtectedRoute access={APP_ROUTES.catalog}>
              <CatalogPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.warehouses.path}
          element={
            <ProtectedRoute access={APP_ROUTES.warehouses}>
              <WarehousesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.users.path}
          element={
            <ProtectedRoute access={APP_ROUTES.users}>
              <UsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={APP_ROUTES.settings.path}
          element={
            <ProtectedRoute access={APP_ROUTES.settings}>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route path={APP_ROUTES.sidebarSettings.path} element={
          <ProtectedRoute access={APP_ROUTES.sidebarSettings}><SidebarSettingsPage /></ProtectedRoute>
        } />
        <Route path="/forbidden" element={<ForbiddenPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  </Routes>
);

export default App;
