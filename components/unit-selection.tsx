'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, MapPin } from 'lucide-react';

import { BrandLogo } from '@/components/brand-logo';
import { StaffInstallButton } from '@/components/staff-install-button';
import { currentUnit, otherUnitUrl } from '@/lib/domain/unit';

const units = ['Piçarras', 'Navegantes'] as const;

export function UnitSelection({ staff = false }: { staff?: boolean }) {
  const destination = staff ? '/entrar/acesso' : '/cliente';
  const preferenceKey = 'tophaus.reservas.unidade.equipe';
  const [ready, setReady] = useState(!staff);

  useEffect(() => {
    if (!staff) return;
    if (new URLSearchParams(window.location.search).get('trocar') === '1') {
      setReady(true);
      return;
    }
    let preferred: string | null = null;
    try {
      preferred = window.localStorage.getItem(preferenceKey);
    } catch {
      // O navegador pode bloquear o armazenamento local.
    }
    if (preferred === currentUnit) {
      window.location.replace(destination);
    } else if (preferred && preferred === (currentUnit === 'Piçarras' ? 'Navegantes' : 'Piçarras') && otherUnitUrl) {
      window.location.replace(`${otherUnitUrl}${destination}`);
    } else {
      setReady(true);
    }
  }, [destination, preferenceKey, staff]);

  function remember(unit: string) {
    if (!staff) return;
    try {
      window.localStorage.setItem(preferenceKey, unit);
    } catch {
      // A escolha continua funcionando sem armazenamento local.
    }
  }

  if (!ready)
    return <main className="grid min-h-screen place-items-center bg-[#f4efe9] text-sm font-semibold text-[#3f281c]">Abrindo sua unidade...</main>;

  return (
    <main className="min-h-screen bg-[#f4efe9] text-[#211811]">
      <header className="bg-black text-white">
        <div className="mx-auto flex min-h-20 max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <BrandLogo compact priority className="rounded-md" />
          <span className="text-xs font-bold uppercase tracking-[0.2em] text-white/85">
            {staff ? 'Reservas · Equipe' : 'Reservas'}
          </span>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-14 pt-10 sm:px-8 sm:pt-16">
        <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#70442a]">
          Top Haus Restaurante
        </p>
        <h1 className="mt-3 max-w-3xl text-3xl font-extrabold tracking-[-0.04em] sm:text-5xl">
          {staff
            ? 'Em qual unidade você vai trabalhar?'
            : 'Onde vamos receber você?'}
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-[#56463b] sm:text-lg">
          {staff
            ? 'Escolha o painel da unidade para começar.'
            : 'Escolha a unidade para ver os horários e fazer sua reserva.'}
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 sm:gap-5">
          {units.map((unit) => {
            const href = staff
              ? unit === currentUnit
                ? destination
                : otherUnitUrl
                  ? `${otherUnitUrl}${destination}`
                  : null
              : unit === currentUnit
                ? unit === 'Navegantes' ? '/navegantes' : '/picarras'
                : otherUnitUrl
                  ? `${otherUnitUrl}/${unit === 'Navegantes' ? 'navegantes' : 'picarras'}`
                  : null;
            const content = (
              <>
                <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#70442a]">
                  <MapPin className="size-4" /> Unidade Top Haus
                </span>
                <strong className="mt-7 block text-3xl font-extrabold uppercase tracking-[-0.04em] sm:text-4xl">
                  {unit}
                </strong>
                <span className="mt-2 block text-sm text-[#584b42]">
                  {staff
                    ? 'Reservas e fila de espera desta unidade'
                    : 'Almoço e rodízio nesta unidade'}
                </span>
                <span className="mt-8 flex min-h-12 items-center justify-between rounded-xl bg-black px-4 text-sm font-bold text-white">
                  {staff ? `Abrir painel ${unit}` : `Reservar em ${unit}`}
                  <ArrowRight className="size-5" />
                </span>
              </>
            );

            return href ? (
              <Link
                key={unit}
                href={href}
                prefetch={false}
                onClick={() => remember(unit)}
                className="flex min-h-58 flex-col rounded-2xl border border-[#d4bda9] bg-white p-6 shadow-[0_10px_25px_rgba(35,22,12,0.08)] transition hover:border-[#78513a] hover:shadow-[0_14px_28px_rgba(35,22,12,0.14)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
              >
                {content}
              </Link>
            ) : (
              <div
                key={unit}
                className="flex min-h-58 flex-col rounded-2xl border border-[#d4bda9] bg-white p-6 opacity-65"
              >
                {content}
                <span className="mt-3 text-xs font-semibold text-[#70442a]">
                  Acesso temporariamente indisponível
                </span>
              </div>
            );
          })}
        </div>

        {staff ? (
          <div className="mx-auto mt-8 max-w-md">
            <StaffInstallButton />
          </div>
        ) : (
          <p className="mt-8 text-center text-sm text-[#594b40]">
            Já tem uma reserva? Escolha a unidade para consultá-la.
          </p>
        )}
      </section>
    </main>
  );
}
