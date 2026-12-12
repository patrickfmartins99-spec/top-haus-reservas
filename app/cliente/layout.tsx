import type { Metadata } from 'next';
import { currentUnit } from '@/lib/domain/unit';

export const metadata: Metadata = {
  title: `Reservas | Top Haus ${currentUnit}`,
  description: 'Reserve seu almoço ou rodízio no Top Haus Restaurante.',
  robots: { index: true, follow: true },
};

export default function CustomerLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
