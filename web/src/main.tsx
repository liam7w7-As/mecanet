import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './App';
import './index.css';
// Primitivas del diseño objetivo, en orden de precedencia:
//   shell.css      -> barra lateral, topbar, tarjetas, KPIs (del HTML de ref.)
//   modernize.css  -> tablas, formularios y chips (de views.css, iterados después)
//   overrides.css  -> desviaciones propias, al final para ganarle a las dos
// Se importan después de index.css para que ganen a las utilidades de Tailwind.
import './styles/shell.css';
import './styles/modernize.css';
// Va último a propósito: `modernize.css` se carga después de `shell.css`, así
// que una variante definida en shell.css no podría ganarle a `.status-chip`.
import './styles/overrides.css';
// Nueva presentación acotada al shell; los documentos aprobados conservan sus estilos.
import './styles/redesign.css';
import './styles/workshop.css';
import './styles/reception.css';
import './styles/commercial.css';
import './styles/workspaces.css';
import './styles/inventory.css';
import './styles/finance-reports.css';
import './styles/mobile-navigation.css';
import './styles/module-reference.css';
import './styles/administration.css';
import './styles/reception-create.css';
import './styles/dashboard.css';
import './styles/workshop-modals.css';
import './styles/import.css';
import './styles/reference-foundation.css';
import './styles/navigation-reference.css';
import './styles/workshop-reference.css';
import './styles/reception-reference.css';
import './styles/commercial-reference.css';
import './styles/quotation-forms-reference.css';
import './styles/work-order-record-reference.css';
import './styles/clients-reference.css';
import './styles/vehicles-reference.css';
import './styles/catalog-reference.css';
import './styles/warehouses-reference.css';
import './styles/purchases-reference.css';
import './styles/reports-reference.css';
import './styles/finance-reference.css';
import './styles/users-reference.css';
import './styles/sales-access-settings.css';
import './styles/interface.css';
import './styles/mobile-readiness.css';
import './styles/workshop-dialogs.css';
import './styles/workshop-reception.css';
import './styles/commercial-create.css';
import './styles/commercial-dp.css';
import './styles/commercial-dialogs.css';
import './styles/vehicle-forms-v38.css';
import './styles/fleet-details-v38.css';
import './styles/inventory-dialogs.css';
import './styles/finance-v38.css';
import './styles/finance-payments.css';
import './styles/finance-analysis.css';
import './styles/settings-reference.css';
import './styles/user-dialogs-v38.css';
import './styles/rac-v38.css';
import { MotionProvider } from './components/animate-ui/motion-config';
import { BrandingProvider } from './components/common/BrandingContext';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { PwaReloadPrompt } from './components/pwa/PwaReloadPrompt';
import { queryClient } from './lib/query-client';
import { useAuthStore } from './stores/auth.store';

const AuthInitializer = () => {
  const checkAuth = useAuthStore((state) => state.checkAuth);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  return (
    <>
      <App />
      <PwaReloadPrompt />
      <OfflineIndicator />
    </>
  );
};

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Elemento root no encontrado en el DOM');
}

ReactDOM.createRoot(rootElement).render(
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <MotionProvider>
        <BrandingProvider>
          <AuthInitializer />
        </BrandingProvider>
      </MotionProvider>
    </BrowserRouter>
  </QueryClientProvider>,
);
