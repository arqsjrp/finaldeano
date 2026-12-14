# Missas de Natal e Ano Novo – Arquidiocese de São José do Rio Preto

Site com três endereços:

| Endereço    | Quem usa         | O que faz |
|-------------|------------------|-----------|
| `/`         | Público          | Mapa, lista e busca dos horários aprovados (forania, cidade, nome, período, transmitidas, perto de mim). Até 25/12 mostra o Natal; a partir de 26/12 às 0h (Brasília) mostra o Ano Novo, sem data para sair. |
| `/cadastro` | Paróquias        | Mesmo link para todas. Escolhem a paróquia, informam horários da matriz e capelas (véspera e dia de Natal e de Ano Novo), se a missa será transmitida (com link) e observações. Endereço é opcional (sem ele o local não tem ponto no mapa). Pode ser enviado várias vezes: o formulário abre com o último envio e só o que mudar é atualizado. |
| `/admin`    | Arquidiocese     | Protegido por senha e fora de qualquer menu. Lista envios pendentes com as **alterações** pedidas (novo / retirado / alterado / endereço) e a prévia de como a paróquia ficará; aprova ou rejeita, tira do ar, reaplica envios do histórico e mostra quais paróquias ainda não enviaram. |

Tecnologia: Next.js (Vercel) + Supabase (Postgres) + Leaflet/OpenStreetMap.

## Publicar (uma vez)

### 1. Banco de dados (Supabase)
1. Crie um projeto em https://supabase.com (região São Paulo).
2. Em **SQL Editor**, cole e rode `supabase/schema.sql` e depois `supabase/funcoes.sql`.
3. Ainda no SQL Editor, cole e rode `supabase/seed.sql` (72 paróquias e 161 capelas do site da Arquidiocese).

> Se você já tinha criado o banco com a versão anterior, basta rodar `supabase/funcoes.sql` (ele adiciona as colunas novas e troca a função de aprovação).
4. Em **Project Settings > API**, copie a **Project URL** e a chave **service_role**.

### 2. GitHub
Crie um repositório **privado** vazio no GitHub e, nesta pasta:
```
git remote add origin https://github.com/SEU_USUARIO/natal-paroquias.git
git push -u origin main
```

### 3. Vercel
1. **Add New > Project** e importe o repositório.
2. Em **Environment Variables**, cadastre (veja `.env.example`):
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_SENHA` – senha da área administrativa
   - `ADMIN_SEGREDO` – texto aleatório longo (ex.: gerado com `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `NEXT_PUBLIC_ANO_NATAL` – `2026`
3. **Deploy**. Cada `git push` na branch `main` publica de novo automaticamente.

## Rodar no computador
```
copy .env.example .env.local   (e preencha)
npm.cmd install
npm.cmd run dev
```
Abra http://localhost:3000, http://localhost:3000/cadastro e http://localhost:3000/admin.

> No PowerShell use `npm.cmd` (a política de execução bloqueia `npm`).

## Como funciona a aprovação
- Um reenvio **não substitui** o que está publicado. Ao receber o envio, o sistema calcula só o que mudou em relação ao publicado (horário novo, horário retirado, transmissão/observação alterada, endereço) e guarda essa lista.
- Ao aprovar, apenas essas alterações são aplicadas; o resto continua igual. Assim, quem só quer corrigir um horário ou acrescentar outro não mexe no restante, e envios de pessoas diferentes da mesma paróquia se somam.
- Se a paróquia corrigir um envio que ainda está pendente, o novo envio já inclui o anterior; ao aprovar o novo, o anterior vira "substituído".
- Envios do Histórico (rejeitados/substituídos) podem ser aplicados depois com "Aplicar estas alterações".
- Locais novos informados pela paróquia e capelas sem paróquia são criados/vinculados na aprovação. Endereços corrigidos são atualizados e o ponto no mapa é recalculado.
- O administrador logado pode ver a página do outro período com `/?visao=natal` ou `/?visao=ano_novo`.

## Lista de paróquias e mapa
`data/locais.json` foi gerado a partir do site da Arquidiocese:
```
npm.cmd run importar       # baixa paróquias e capelas
npm.cmd run geocodificar   # converte endereços em coordenadas (OpenStreetMap, ~5 min)
npm.cmd run seed-sql       # gera supabase/seed.sql (pode rodar de novo no Supabase sem perder dados)
```
Relatórios: `data/relatorio-importacao.txt` (capelas sem paróquia identificada, locais sem endereço) e `data/geocodificacao.txt` (endereços não encontrados ou aproximados). Locais sem coordenada aparecem na lista, mas não no mapa; quando a paróquia informar o endereço no cadastro, o ponto é calculado na aprovação.

## Segurança
- O banco só é acessado pelo servidor com a chave `service_role` (nunca enviada ao navegador). RLS ligado: a chave pública não grava nada e não lê os envios (que têm nome e contato).
- Sessão do admin em cookie httpOnly assinado (HMAC), 12 h.
- Formulário com validação no servidor e campo-armadilha contra robôs. Todo envio passa pela aprovação.
