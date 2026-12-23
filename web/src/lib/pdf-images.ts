export const preparePdfImages = async (root: HTMLElement): Promise<void> => {
  if (root.querySelector('[data-pdf-image-error]')) throw new Error('Una foto no está disponible');
  await Promise.all(
    Array.from(root.querySelectorAll('img')).map((image) => {
      // Only catalog thumbnails are optional. Inspection and attached photos remain mandatory.
      const optional = image.hasAttribute('data-pdf-thumbnail');
      if (image.complete) {
        return optional || image.naturalWidth > 0
          ? Promise.resolve()
          : Promise.reject(new Error('No se pudo cargar una imagen del documento'));
      }
      return new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timeout);
          image.removeEventListener('load', loaded);
          image.removeEventListener('error', failed);
        };
        const loaded = () => {
          cleanup();
          optional || image.naturalWidth > 0 ? resolve() : reject(new Error('Imagen vacía'));
        };
        const failed = () => {
          cleanup();
          if (optional) resolve();
          else reject(new Error('No se pudo cargar una foto del documento'));
        };
        const timeout = setTimeout(() => {
          cleanup();
          if (optional) resolve();
          else reject(new Error('Las fotos no terminaron de cargar'));
        }, 15000);
        image.addEventListener('load', loaded, { once: true });
        image.addEventListener('error', failed, { once: true });
      });
    }),
  );
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  if (root.querySelector('[data-pdf-image-error]')) throw new Error('Una foto no está disponible');
};
