import type { Metadata, Viewport } from 'next';
import { currentUnit } from '@/lib/domain/unit';
import './globals.css';

const isStaffSurface = false;
const title = `Reservas | Top Haus ${currentUnit}`;

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  ),
  applicationName: 'Top Haus Reservas',
  title: isStaffSurface ? `Equipe | Top Haus ${currentUnit}` : title,
  description: isStaffSurface
    ? 'Ambiente interno para gestão de reservas do Top Haus.'
    : 'Reserve seu almoço ou rodízio no Top Haus Restaurante.',
  robots: isStaffSurface ? { index: false, follow: false } : undefined,
  openGraph: {
    title: isStaffSurface ? `Equipe | Top Haus ${currentUnit}` : title,
    description: isStaffSurface
      ? 'Ambiente interno para gestão de reservas do Top Haus.'
      : 'Reserve seu almoço ou rodízio no Top Haus Restaurante.',
    images: [
      {
        url: '/logo-tophaus.jpg',
        width: 794,
        height: 447,
        type: 'image/jpeg',
        alt: 'Logotipo oficial do Top Haus',
      },
    ],
    locale: 'pt_BR',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: isStaffSurface ? `Equipe | Top Haus ${currentUnit}` : title,
    description: isStaffSurface
      ? 'Ambiente interno para gestão de reservas do Top Haus.'
      : 'Reserve seu almoço ou rodízio no Top Haus Restaurante.',
    images: ['/logo-tophaus.jpg'],
  },
};

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#000000',
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
