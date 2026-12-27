import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Reservas | Top Haus Navegantes',
  description: 'Faça sua reserva na unidade Top Haus Navegantes.',
};

export default function NavegantesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
