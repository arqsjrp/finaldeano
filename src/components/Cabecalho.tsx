import Image from 'next/image';
import Link from 'next/link';
import Brasao from './Brasao';

const SITE = 'https://arquidiocesesjrp.org.br/';

/** Cabeçalho no padrão do site da Arquidiocese: banner oficial com os brasões e barra azul. */
export default function Cabecalho({ atual }: { atual?: 'horarios' | 'cadastro' }) {
  return (
    <header>
      {/* telas médias/grandes: banner oficial (brasão da Arquidiocese + brasão do Arcebispo) */}
      <div className="banner hidden sm:block">
        <div className="mx-auto max-w-[1500px] bg-creme-100">
          <Image src="/img/cabecalho.png" alt="Arquidiocese de São José do Rio Preto" width={1500} height={179} priority className="h-auto w-full" />
        </div>
      </div>

      {/* celular: brasão + nome */}
      <div className="flex items-center gap-3 bg-creme-100 px-4 py-2 sm:hidden">
        <Brasao altura={64} priority />
        <span className="font-serif leading-tight text-slate-800">
          <span className="block text-xs tracking-wider">Arquidiocese de</span>
          <span className="block text-base font-semibold">São José do Rio Preto</span>
        </span>
      </div>

      <nav className="bg-azul-500 text-sm font-medium text-white">
        <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-2 sm:px-4">
          <a href={SITE} className="whitespace-nowrap px-3 py-3 hover:bg-azul-600">
            Início
          </a>
          <Link href="/" className={`whitespace-nowrap px-3 py-3 hover:bg-azul-600 ${atual === 'horarios' ? 'bg-azul-700' : ''}`}>
            <span className="sm:hidden">Horários</span>
            <span className="hidden sm:inline">Horários de Natal e Ano Novo</span>
          </Link>
          {atual === 'cadastro' && (
            <span className="whitespace-nowrap bg-azul-700 px-3 py-3">
              <span className="sm:hidden">Cadastro</span>
              <span className="hidden sm:inline">Cadastro das paróquias</span>
            </span>
          )}
        </div>
      </nav>
    </header>
  );
}
