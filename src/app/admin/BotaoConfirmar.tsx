'use client';

/** Botão que envia uma ação do servidor só depois de o usuário confirmar. */
export default function BotaoConfirmar({
  acao,
  campos,
  mensagem,
  children,
  className = 'btn btn-sec text-red-700',
}: {
  acao: (form: FormData) => Promise<void>;
  campos: Record<string, string | number>;
  mensagem: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <form
      action={acao}
      onSubmit={(e) => {
        if (!window.confirm(mensagem)) e.preventDefault();
      }}
    >
      {Object.entries(campos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button className={className}>{children}</button>
    </form>
  );
}
