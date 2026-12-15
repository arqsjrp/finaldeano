import Brasao from './Brasao';

export default function Rodape() {
  return (
    <footer className="bg-azul-900 text-sm text-white/80">
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-4 px-4 py-8 text-center sm:flex-row sm:text-left">
        <Brasao altura={72} />
        <div className="flex-1">
          <p className="font-serif text-white">Arquidiocese de São José do Rio Preto</p>
          <p className="mt-1 text-xs text-white/60">
            Horários informados pelas paróquias. Em caso de dúvida, confirme com a secretaria paroquial. Mapa © colaboradores do
            OpenStreetMap.
          </p>
        </div>
        <div className="flex flex-col items-center gap-1 text-xs font-semibold sm:items-end">
          <a href="/imprimir" className="text-white/80 hover:underline">
            Lista para imprimir
          </a>
          <a href="https://arquidiocesesjrp.org.br/" className="text-dourado-300 hover:underline">
            arquidiocesesjrp.org.br
          </a>
        </div>
      </div>
    </footer>
  );
}
