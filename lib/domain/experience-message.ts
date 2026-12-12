const isNavegantes = process.env.NEXT_PUBLIC_TOP_HAUS_UNIT === 'navegantes';
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (isNavegantes
    ? 'https://reservas-tophaus-navegantes.netlify.app'
    : 'https://reservas-tophaus.netlify.app');

export const GOOGLE_REVIEW_SHORT_URL = `${siteUrl.replace(/\/$/, '')}/avaliar`;
export const EXPERIENCE_DELAY_MINUTES = 40;
export const LONG_WAIT_MINUTES = 30;
export const GOOGLE_REVIEW_DESTINATION = isNavegantes
  ? 'https://www.google.com/search?q=top+haus+navegantes#lrd=0x94d8ce0f7731a445:0x83dc64780f0f5748,1,,,,'
  : 'https://www.google.com/search?q=top+haus+pi%C3%A7arras#lrd=0x94d8d381fe86627d:0x97e53b2651fdce0d,1,,,,';
