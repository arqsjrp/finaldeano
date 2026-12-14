// Sessão simples do administrador: cookie httpOnly assinado com HMAC.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

const COOKIE = 'admin_sessao';
const DURACAO_MS = 1000 * 60 * 60 * 12; // 12 horas

function segredo(): string {
  const s = process.env.ADMIN_SEGREDO;
  if (!s || s.length < 16) throw new Error('Configure ADMIN_SEGREDO (mínimo 16 caracteres)');
  return s;
}

function assinar(valor: string): string {
  return createHmac('sha256', segredo()).update(valor).digest('hex');
}

function iguais(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function senhaConfere(senha: string): boolean {
  const certa = process.env.ADMIN_SENHA;
  if (!certa) return false;
  // compara os HMACs para não vazar o tamanho da senha
  return iguais(assinar(`senha:${senha}`), assinar(`senha:${certa}`));
}

export async function criarSessao(): Promise<void> {
  const expira = Date.now() + DURACAO_MS;
  const token = `${expira}.${assinar(String(expira))}`;
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: DURACAO_MS / 1000,
  });
}

export async function encerrarSessao(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

export async function eAdmin(): Promise<boolean> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return false;
  const [expira, assinatura] = token.split('.');
  if (!expira || !assinatura) return false;
  if (!iguais(assinatura, assinar(expira))) return false;
  return Number(expira) > Date.now();
}
