import { ArrowLeft } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import RentalQuotationForm from '../../components/rentals/RentalQuotationForm';
import { useRentalQuotation } from '../../hooks/useRentalQuotations';
import { useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { APP_ROUTES } from '../../lib/route-access';

const back = (
  <Link className="insights-secondary" to={APP_ROUTES.rentACarQuotations.path}>
    <ArrowLeft aria-hidden="true" /> Volver a cotizaciones
  </Link>
);

/** Full-page quotation editor, like Nueva OT: the list stays behind in the router history. */
export default function RentalQuotationEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const quoteId = id ? Number(id) : null;
  const quote = useRentalQuotation(quoteId ?? 0, quoteId !== null);
  const vehicles = useRentalVehicles(true);
  const loading = vehicles.isPending || (quoteId !== null && quote.isPending);
  // A fleet-list failure is shown (and retried) inside the form, sharing its query cache.
  const failed = quoteId !== null && quote.isError;
  const onClose = () => navigate(APP_ROUTES.rentACarQuotations.path);

  if (loading) return <section className="insights-page" aria-label="Cotización Rent a Car">
    {back}<p role="status" className="rental-quote-muted">Cargando cotización…</p>
  </section>;
  if (failed || (quoteId !== null && !quote.data)) return <section className="insights-page grid gap-3" aria-label="Cotización Rent a Car">
    {back}
    <p role="alert" className="rental-quote-error">
      {getApiErrorMessage(quote.error ?? vehicles.error, 'No se pudo cargar la cotización.')}
    </p>
    <button type="button" className="insights-secondary justify-self-start" onClick={() => {
      void vehicles.refetch(); if (quoteId !== null) void quote.refetch();
    }}>Reintentar</button>
  </section>;
  if (quoteId !== null && quote.data?.estado !== 'cotizada') return <section className="insights-page grid gap-3" aria-label="Cotización Rent a Car">
    {back}
    <p role="alert" className="rental-quote-error">Esta cotización ya no se puede editar.</p>
  </section>;

  return <RentalQuotationForm layout="page" vehicles={vehicles.data ?? []}
    quote={quoteId !== null ? quote.data : undefined} onClose={onClose} onSaved={onClose} />;
}
