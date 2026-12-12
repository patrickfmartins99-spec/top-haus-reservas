export const currentUnit =
  process.env.NEXT_PUBLIC_TOP_HAUS_UNIT === 'navegantes'
    ? 'Navegantes'
    : 'Piçarras';

export const otherUnit =
  currentUnit === 'Navegantes' ? 'Piçarras' : 'Navegantes';
export const otherUnitUrl =
  process.env.NEXT_PUBLIC_OTHER_UNIT_URL?.replace(/\/$/, '') ?? '';
