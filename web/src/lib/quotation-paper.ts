// Letter at 96 dpi. Keep the binding edge clear on every sheet, including photos.
const left = 70;
const right = 28;
export const QUOTATION_CONTENT_WIDTH = 816 - left - right;
export const QUOTATION_SHEET_STYLE = {
  width: 816,
  minHeight: 1056,
  boxSizing: 'border-box',
  padding: `34px ${right}px 26px ${left}px`,
  fontFamily: 'Poppins, Arial, sans-serif',
  letterSpacing: 0,
} as const;
