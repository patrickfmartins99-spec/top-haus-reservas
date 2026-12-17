import { BrandLogo } from '@/components/brand-logo';

export function MaintenanceNotice({ staff = false }: { staff?: boolean }) {
  return (
    <main className="flex min-h-screen flex-col bg-[#f4efe9] text-[#211811]">
      <header className="bg-black px-5 py-5 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <BrandLogo compact priority className="rounded-md" />
          <span className="text-right text-xs font-bold uppercase tracking-[0.16em] text-white/85">
            Reservas · Navegantes
          </span>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-5xl flex-1 items-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-2xl rounded-3xl border border-[#d7c4b3] bg-white p-7 shadow-[0_16px_40px_rgba(35,22,12,0.1)] sm:p-12">
          <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#70442a]">
            Unidade Navegantes
          </p>
          <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-[-0.04em] sm:text-5xl">
            {staff ? 'Painel em manutenção' : 'Reservas em manutenção'}
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-[#4f4035] sm:text-lg">
            {staff
              ? 'Estamos ajustando o sistema de reservas da unidade de Navegantes. O acesso da equipe voltará assim que a manutenção terminar.'
              : 'Estamos cuidando do sistema de reservas da unidade de Navegantes. Em breve, você poderá fazer sua reserva por aqui.'}
          </p>
          {staff ? (
            <p className="mt-6 rounded-2xl bg-[#f4e7d7] p-4 text-sm font-semibold leading-6 text-[#4a3020]">
              Para acompanhar reservas e fila de espera durante a manutenção, fale com a administração da unidade.
            </p>
          ) : (
            <a
              href="https://wa.me/554733425114"
              className="mt-7 inline-flex min-h-12 items-center justify-center rounded-xl bg-black px-6 text-sm font-bold text-white hover:bg-[#3b281c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              Falar com a equipe pelo WhatsApp
            </a>
          )}
          <p className="mt-7 text-sm text-[#69584b]">
            Agradecemos a compreensão. 🤎
          </p>
        </div>
      </section>
    </main>
  );
}
