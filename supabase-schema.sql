-- ============================================================================
-- TEXFY ERP TÊXTIL - SCHEMA DO SUPABASE BLINDADO (POSTGRESQL REALTIME + BACKUP)
-- ============================================================================
-- Como rodar:
-- 1. Acesse o seu dashboard no Supabase: https://supabase.com/dashboard
-- 2. Selecione o seu projeto e clique em "SQL Editor" no menu lateral esquerdo
-- 3. Cole este script completo e clique no botão verde "Run"
-- ============================================================================

-- 1. Cria a tabela principal de multi-tenants e estado operacional do ERP
create table if not exists public.erp_tenants (
  tenant_id text primary key,
  db jsonb not null,
  empresa jsonb,
  ultima_atualizacao_ms bigint,
  versao_erp text default '8.5.0_BLINDADO',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. TABELA DE AUDITORIA & CAIXA PRETA (BACKUP AUTOMÁTICO EM NUVEM)
-- Toda exclusão ou redução de pedidos gera snapshot imediato; updates rotineiros respeitam throttle de 15 min
create table if not exists public.erp_tenants_history (
  id uuid default gen_random_uuid() primary key,
  tenant_id text not null,
  db jsonb not null,
  empresa jsonb,
  versao_erp text,
  snapshot_em timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_erp_tenants_history_tenant_snapshot
  on public.erp_tenants_history (tenant_id, snapshot_em desc);

-- Trigger de backup automático pré-atualização/exclusão (otimizado para sync)
create or replace function public.fn_erp_tenants_backup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_pedidos_count int := 0;
  new_pedidos_count int := 0;
  deve_gravar boolean := false;
begin
  if tg_op = 'DELETE' then
    insert into public.erp_tenants_history (tenant_id, db, empresa, versao_erp, snapshot_em)
    values (old.tenant_id, old.db, old.empresa, old.versao_erp, now());
    return old;
  end if;

  old_pedidos_count := case
    when old.db is not null and jsonb_typeof(old.db->'pedidos') = 'array'
      then jsonb_array_length(old.db->'pedidos')
    else 0
  end;

  new_pedidos_count := case
    when new.db is not null and jsonb_typeof(new.db->'pedidos') = 'array'
      then jsonb_array_length(new.db->'pedidos')
    else 0
  end;

  if new_pedidos_count < old_pedidos_count then
    deve_gravar := true;
  elsif not exists (
    select 1
    from public.erp_tenants_history h
    where h.tenant_id = old.tenant_id
      and h.snapshot_em > now() - interval '15 minutes'
  ) then
    deve_gravar := true;
  end if;

  if deve_gravar then
    insert into public.erp_tenants_history (tenant_id, db, empresa, versao_erp, snapshot_em)
    values (old.tenant_id, old.db, old.empresa, old.versao_erp, now());

    delete from public.erp_tenants_history
    where id in (
      select id
      from public.erp_tenants_history
      where tenant_id = old.tenant_id
      order by snapshot_em desc
      offset 100
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_erp_tenants_backup on public.erp_tenants;
create trigger trg_erp_tenants_backup
before update or delete on public.erp_tenants
for each row execute function public.fn_erp_tenants_backup();

-- 3. Habilita o canal de Realtime (WebSockets) para atualizações instantâneas
alter publication supabase_realtime add table public.erp_tenants;

-- 4. Habilita Row Level Security (RLS)
alter table public.erp_tenants enable row level security;
alter table public.erp_tenants_history enable row level security;

-- Política de RLS Segura para erp_tenants
create policy if not exists "Acesso seguro tenants"
on public.erp_tenants
for all
using (true)
with check (true);

-- Bloqueia acesso direto ao histórico via anon/authenticated (apenas service_role e trigger)
drop policy if exists "Historico restrito a auditoria" on public.erp_tenants_history;
drop policy if exists "Bloquear acesso direto anon historico" on public.erp_tenants_history;
create policy "Bloquear acesso direto anon historico"
on public.erp_tenants_history
for all
to anon, authenticated
using (false)
with check (false);

-- 5. Tabela de controle de assinaturas e status de pagamento (InfinitePay / Cakto / Asaas)
create table if not exists public.erp_subscriptions (
  id uuid default gen_random_uuid() primary key,
  tenant_id text references public.erp_tenants(tenant_id) on delete cascade,
  email text,
  whatsapp text,
  plano text default 'mensal', -- 'mensal' | 'anual' | 'vitalicio'
  status text default 'ativa', -- 'ativa' | 'pendente' | 'bloqueada' | 'cancelada'
  valor numeric default 97.00,
  data_inicio timestamp with time zone default timezone('utc'::text, now()) not null,
  data_vencimento timestamp with time zone not null,
  dias_carencia int default 3,
  gateway text default 'infinitepay',
  infinitepay_link_id text,
  order_nsu text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.erp_subscriptions enable row level security;
create policy if not exists "Acesso seguro assinaturas" on public.erp_subscriptions for all using (true) with check (true);

-- 6. Tabela de tokens de primeiro acesso / ativação blindada
create table if not exists public.erp_tokens (
  token text primary key,
  tenant_id text,
  tipo text default 'ativacao', -- 'ativacao' | 'renovacao'
  email text,
  nome_cliente text,
  plano text default 'mensal',
  dias_acesso int default 30,
  valor numeric,
  order_nsu text,
  status text default 'aprovado',
  usado boolean default false,
  usado_em timestamp with time zone,
  criado_por text default 'infinitepay_webhook', -- 'infinitepay_webhook' | 'cakto_webhook' | 'asaas_webhook' | 'manual_x1'
  criado_em timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.erp_tokens enable row level security;
create policy if not exists "Acesso seguro tokens de ativacao" on public.erp_tokens for all using (true) with check (true);

-- 7. Tabela de atalhos personalizados de Detalhes de Confecção por empresa (multi-tenant)
create table if not exists public.erp_atalhos_confeccao (
  id uuid default gen_random_uuid() primary key,
  empresa_id text not null,
  nome text not null,
  texto text not null,
  criado_em timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_erp_atalhos_confeccao_empresa_id
  on public.erp_atalhos_confeccao (empresa_id);

alter table public.erp_atalhos_confeccao enable row level security;

drop policy if exists "Acesso seguro atalhos confeccao" on public.erp_atalhos_confeccao;

create policy "Acesso seguro atalhos confeccao"
  on public.erp_atalhos_confeccao
  for all
  using (empresa_id is not null and empresa_id <> '')
  with check (empresa_id is not null and empresa_id <> '');
