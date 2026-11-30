import type { Quotation } from '../../types/entities';

export default function QuotationPhotoGallery({ quotation }: {
  quotation: Pick<Quotation, 'fotoUrl' | 'fotoUrls'>;
}) {
  const urls = quotation.fotoUrls ?? (quotation.fotoUrl ? [quotation.fotoUrl] : []);
  if (!urls.length) return null;

  return (
    <section aria-label="Fotos adjuntas" className="space-y-2 rounded-lg border border-brand-line bg-white px-4 py-3">
      <h3 className="text-sm font-semibold text-brand-primaryInk">Fotos adjuntas</h3>
      <ul className="flex flex-wrap gap-2">
        {urls.map((url, index) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Ver foto adjunta ${index + 1}`}
              className="block h-16 w-20 overflow-hidden rounded-lg border border-brand-line bg-brand-pale focus-visible:outline focus-visible:outline-brand-primaryInk"
            >
              <img src={url} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
