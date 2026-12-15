import Image from 'next/image';

// Brasão oficial completo da Arquidiocese (1855 x 2560). Informe a altura; a largura segue a proporção.
const PROPORCAO = 1855 / 2560;

export default function Brasao({ altura, className, priority }: { altura: number; className?: string; priority?: boolean }) {
  return (
    <Image
      src="/img/brasao-arquidiocese.png"
      alt="Brasão da Arquidiocese de São José do Rio Preto"
      width={Math.round(altura * PROPORCAO)}
      height={altura}
      priority={priority}
      className={className}
    />
  );
}
