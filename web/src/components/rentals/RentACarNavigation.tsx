import { CalendarDays, CalendarRange, CircleDollarSign, FileCheck2, FileText, FolderOpen, Menu, Settings } from 'lucide-react';
import { matchPath, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { APP_ROUTES } from '../../lib/route-access';

import './rental-navigation.css';

export const rentACarTabs = [
  { value: 'reservas', label: 'Reservas', icon: CalendarDays, path: APP_ROUTES.rentACar.path },
  { value: 'cotizaciones', label: 'Cotizaciones', icon: FileText, path: APP_ROUTES.rentACarQuotations.path },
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
  const goTo = (value: string) => {
    const tab = rentACarTabs.find((entry) => entry.value === value);
    if (!tab) return;
    const nextParams = new URLSearchParams(params);
    nextParams.delete('tab');
    navigate({ pathname: tab.path, search: nextParams.toString(), hash: location.hash });
    onNavigate?.();
  };

  return (
    <div className="rental-navigation">
      <label className="rental-navigation-select"><Menu aria-hidden="true" /><span>Sección Rent a Car</span>
        <select title="Sección Rent a Car" value={selectedTab} onChange={(event) => goTo(event.target.value)}>
          {rentACarTabs.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <nav aria-label="Rent a Car" className="insights-tabs">
        {rentACarTabs.map(({ value, label, icon: Icon }) => (
          <button key={value} type="button" aria-current={selectedTab === value ? 'page' : undefined}
            onClick={() => goTo(value)}>
            <Icon aria-hidden="true" /> {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
