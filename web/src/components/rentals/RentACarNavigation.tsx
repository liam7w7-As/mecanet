import { CalendarDays, CalendarRange, CarFront, CircleDollarSign, FileCheck2, FileText, FolderOpen, Settings } from 'lucide-react';
import { matchPath, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { APP_ROUTES } from '../../lib/route-access';

export const rentACarTabs = [
  { value: 'reservas', label: 'Reservas', icon: CalendarDays, path: APP_ROUTES.rentACar.path },
  { value: 'cotizaciones', label: 'Cotizaciones', icon: FileText, path: APP_ROUTES.rentACarQuotations.path },
  { value: 'vehiculos', label: 'Vehículos', icon: CarFront, path: APP_ROUTES.rentACarVehicles.path },
  { value: 'contratos', label: 'Contratos', icon: FileCheck2, path: APP_ROUTES.rentACarContracts.path },
  { value: 'tarifas', label: 'Tarifas', icon: CircleDollarSign, path: APP_ROUTES.rentACarTariffs.path },
  { value: 'documentos', label: 'Documentos', icon: FolderOpen, path: APP_ROUTES.rentACarDocuments.path },
  { value: 'calendario', label: 'Calendario', icon: CalendarRange, path: APP_ROUTES.rentACarCalendar.path },
  { value: 'configuracion', label: 'Configuración', icon: Settings, path: APP_ROUTES.rentACarSettings.path },
] as const;

export default function RentACarNavigation({ activeTab, onNavigate }: { activeTab?: string; onNavigate?: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const selectedTab = activeTab
    ?? rentACarTabs.find(({ path }) => path !== APP_ROUTES.rentACar.path && matchPath(path, location.pathname))?.value
    ?? rentACarTabs.find(({ value }) => value === params.get('tab'))?.value
    ?? 'reservas';

  return (
    <nav aria-label="Rent a Car" className="insights-tabs">
      {rentACarTabs.map(({ value, label, icon: Icon, path }) => (
        <button key={value} type="button" aria-current={selectedTab === value ? 'page' : undefined}
          onClick={() => {
            const nextParams = new URLSearchParams(params);
            nextParams.delete('tab');
            navigate({ pathname: path, search: nextParams.toString(), hash: location.hash });
            onNavigate?.();
          }}>
          <Icon aria-hidden="true" /> {label}
        </button>
      ))}
    </nav>
  );
}
