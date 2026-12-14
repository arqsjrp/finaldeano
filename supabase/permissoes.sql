-- Libera a chave secreta do servidor (service_role) para usar as tabelas do site.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.locais, public.envios, public.horarios to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.aprovar_envio(uuid) to service_role;
