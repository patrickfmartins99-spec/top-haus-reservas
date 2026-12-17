import type { Metadata, Viewport } from 'next';
import './globals.css';

const title = 'Reservas | Top Haus';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  ),
  applicationName: 'Top Haus Reservas',
  title,
  description: 'Escolha a unidade Top Haus para reservar seu almoço ou rodízio.',
  openGraph: {
    title,
    description: 'Escolha a unidade Top Haus para reservar seu almoço ou rodízio.',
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
    title,
    description: 'Escolha a unidade Top Haus para reservar seu almoço ou rodízio.',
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
