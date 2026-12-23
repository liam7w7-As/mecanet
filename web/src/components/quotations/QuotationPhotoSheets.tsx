import { layoutInspectionPhotos } from '@unithor/shared';
import { useState } from 'react';

import { QUOTATION_CONTENT_WIDTH, QUOTATION_SHEET_STYLE } from '../../lib/quotation-paper';
import { useCompanyBranding } from '../common/BrandingContext';
import BrandLogo from '../common/BrandLogo';

import type { Quotation } from '../../types/entities';

const PHOTOS_PER_SHEET = 9;

/** Match the persisted attachment list shown by QuotationPhotoGallery, including legacy quotes. */
export const getQuotationPhotoPages = (quotation: Pick<Quotation, 'fotoUrl' | 'fotoUrls'>): string[][] => {
  const urls = quotation.fotoUrls ?? (quotation.fotoUrl ? [quotation.fotoUrl] : []);
  const pages: string[][] = [];
  for (let offset = 0; offset < urls.length; offset += PHOTOS_PER_SHEET) {
    pages.push(urls.slice(offset, offset + PHOTOS_PER_SHEET));
  }
  return pages;
};

function PhotoSheet({ urls, code, offset, pageNumber, totalPages }: {
  urls: string[]; code: string; offset: number; pageNumber: number; totalPages: number;
}) {
  const company = useCompanyBranding();
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const rows = layoutInspectionPhotos(urls.map((url) => ratios[url] ?? 4 / 3), QUOTATION_CONTENT_WIDTH, 212);

  return <div data-quotation-photo-sheet className="pdf-paper-sheet mx-auto flex flex-col justify-between bg-white text-slate-800 shadow-2xl"
    style={QUOTATION_SHEET_STYLE}>
    <div>
      <div className="flex items-start justify-between border-b-2 border-[#0E2B4E] pb-2">
        <BrandLogo heightClassName="h-8" alt={company.nombreComercial} />
        <div className="text-right text-[#0E2B4E]">
          <h2 className="text-sm font-black">REGISTRO FOTOGRÁFICO</h2>
          <div className="text-xs font-bold">{code}</div>
        </div>
      </div>
      <section aria-label="Fotos adjuntas de la cotización" className="mt-4 border-t border-brand-line pt-2">
        <div className="mb-2 text-[9px] font-bold text-brand-primary">Fotos adjuntas de la cotización</div>
        <div className="space-y-2">{rows.map((row) => <div key={row.startIndex} className="flex justify-center gap-2" style={{ breakInside: 'avoid' }}>
          {row.widths.map((width, index) => {
            const url = urls[row.startIndex + index];
            const label = `Foto adjunta ${offset + row.startIndex + index + 1}`;
            return <figure key={`${url}-${index}`} className="m-0 min-w-0" style={{ width }}>
              <div className="overflow-hidden rounded-sm bg-brand-pale" style={{ height: row.height }}>
                {failed[url] ? <span data-pdf-image-error className="flex h-full items-center justify-center text-center text-[8px] text-brand-muted">Imagen no disponible</span>
                  : <img data-quotation-photo src={url} alt={label} className="block h-full w-full object-contain"
                    onLoad={({ currentTarget }) => {
                      const ratio = currentTarget.naturalWidth / currentTarget.naturalHeight;
                      if (Number.isFinite(ratio) && ratio > 0) {
                        setRatios((current) => current[url] === ratio ? current : { ...current, [url]: ratio });
                      }
                    }} onError={() => setFailed((current) => ({ ...current, [url]: true }))} />}
              </div>
              <figcaption className="mt-1 break-words text-center text-[8px] font-semibold leading-3 text-brand-muted">{label}</figcaption>
            </figure>;
          })}
        </div>)}</div>
      </section>
    </div>
    <div className="mt-3 flex justify-between border-t border-slate-200 pt-1 text-[9px] text-slate-500">
      <div>{company.nombreComercial} | Anexo fotográfico de cotización | {code}</div>
      <div>Página {pageNumber} de {totalPages}</div>
    </div>
  </div>;
}

export default function QuotationPhotoSheets({ quotation, firstPage, totalPages }: {
  quotation: Quotation; firstPage: number; totalPages: number;
}) {
  return <>{getQuotationPhotoPages(quotation).map((urls, index) => <PhotoSheet key={index}
    urls={urls} code={quotation.codigo} offset={index * PHOTOS_PER_SHEET} pageNumber={firstPage + index} totalPages={totalPages} />)}</>;
}
