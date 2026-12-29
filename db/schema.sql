
do $$ begin
 if not exists(select from pg_roles where rolname='stockscan_client') then create role stockscan_client nologin;end if;
end $$;
grant stockscan_client to current_user;
grant usage on schema public to stockscan_client;
create function stock_actor() returns uuid language sql stable as $$ select nullif(current_setting('app.actor',true),'')::uuid $$;
create table accounts(id uuid primary key default gen_random_uuid(), email text not null unique, password_hash text not null, name text default '',created timestamptz default now());
create table account_tokens(digest text primary key, owner_id uuid not null references accounts on delete cascade, purpose text not null, expires timestamptz not null);
create index on account_tokens(owner_id,purpose);
create index on account_tokens(expires);
create table auth_attempts(bucket text primary key, hits int not null, expires timestamptz not null);
create table files(id uuid primary key default gen_random_uuid(),owner_id uuid not null default stock_actor() references accounts, ext text not null, content bytea not null, created timestamptz default now());
alter table files enable row level security;
grant select,insert on files to stockscan_client;
create policy owned_files on files to stockscan_client using(owner_id=stock_actor()) with check(owner_id=stock_actor());
create table image_links(digest text primary key,file_id uuid references files on delete cascade,expires timestamptz not null);
create index on image_links(expires);
revoke all on accounts,account_tokens,auth_attempts,image_links from public,stockscan_client;
create table stores(
 id uuid primary key, owner_id uuid not null default stock_actor() references accounts,
 name text not null check(trim(name)<>''), settings jsonb not null, rev bigint not null default 0,
 updated timestamptz default now(), deleted boolean default false
);
create index on stores(owner_id);
create table products(
 store uuid references stores, id uuid, data jsonb not null,
 price numeric(14,2) check(price>=0), cost numeric(14,2) check(cost>=0),
 version int default 1, exported int, uploaded int, deleted boolean default false,
 updated timestamptz default now(), primary key(store,id)
);
create table product_variants(
 store uuid, id uuid, product uuid not null, color text not null, size text not null, system text not null,
 sku text not null check(trim(sku)<>''), qty integer not null check(qty>=0),
 price numeric(14,2) check(price>=0), cost numeric(14,2) check(cost>=0),
 extra jsonb, created timestamptz default now(), updated timestamptz default now(),
 primary key(store,id), foreign key(store,product) references products
);
create unique index unique_sku on product_variants(store,lower(trim(sku)));
create unique index unique_option on product_variants(store,product,lower(trim(color)),lower(trim(size)),lower(trim(system)));
create table barcode_variant_links(
 store uuid, code text check(length(trim(code)) between 1 and 512), variant uuid,
 primary key(store,code,variant),foreign key(store,variant) references product_variants on delete cascade
);
create index on barcode_variant_links(store,variant);
create table inventory_sessions(
 store uuid references stores,id uuid, name text not null, location text, notes text,
 additive boolean not null,status text default 'active' check(status in ('active','paused','done')),
 started timestamptz default now(),ended timestamptz,primary key(store,id)
);
create unique index one_active on inventory_sessions(store) where status='active';
create table inventory_session_counts(
 store uuid,session uuid,variant uuid,product uuid,qty int not null check(qty>=0),snapshot jsonb not null,
 primary key(store,session,variant),foreign key(store,session) references inventory_sessions
);
create table inventory_transactions(
 store uuid references stores,id bigint generated always as identity primary key, actor uuid default stock_actor(),
 stamp timestamptz default now(),session uuid,product uuid,variant uuid,barcode text,
 kind text not null,prev int,delta int,next int,notes text,snapshot jsonb,reversal bigint unique references inventory_transactions
);
create index on inventory_transactions(store,id desc);
create table export_history(store uuid references stores,id uuid,path text not null,kind text,stamp timestamptz default now(),primary key(store,id));
create table export_items(store uuid,export uuid,product uuid,version int,variants int,primary key(store,export,product),
 foreign key(store,export) references export_history,foreign key(store,product) references products);
create table requests(store uuid references stores,id uuid,primary key(store,id));

alter table stores enable row level security;
create policy mine on stores for select to stockscan_client using(owner_id=stock_actor() and not deleted);
revoke all on stores from stockscan_client;
grant select on stores to stockscan_client;
do $$
declare t text;
begin
 foreach t in array array['products','product_variants','barcode_variant_links','inventory_sessions','inventory_session_counts','inventory_transactions','export_history','export_items','requests'] loop
 execute format('alter table %I enable row level security',t);
 execute format('revoke all on %I from stockscan_client',t);
 execute format('grant select on %I to stockscan_client',t);
 execute format('create policy mine on %I for select to stockscan_client using(exists(select from stores s where s.id=store))',t);
 end loop;
end $$;

create function apply_stock(s uuid,r bigint,k uuid,a text,d jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 current_rev bigint; pid uuid; vid uuid; sid uuid; v jsonb; oldv product_variants; n int; b int; item record;
 op inventory_transactions; info jsonb; kind text; mode_add boolean; eid uuid; change int;
begin
 if stock_actor() is null or r is null then raise exception 'unauthorized'; end if;
 if a='store' and r=-1 then
 insert into stores(id,name,settings) values(s,d->>'name',d) on conflict do nothing;
 end if;
 select rev into current_rev from stores where id=s and owner_id=stock_actor() and not deleted for update;
 if not found then raise exception 'unauthorized'; end if;
 if exists(select from requests where store=s and id=k) then return; end if;
 if current_rev is distinct from r and not (a='store' and r=-1 and current_rev=0) then raise exception 'stale'; end if;
 insert into requests values(s,k);
 pid:=(d->>'id')::uuid;
 sid:=(d->>'session')::uuid;
 if a='store' then
 update stores set name=d->>'name',settings=d where id=s;
 elsif a='deleteStore' then
 update stores set deleted=true where id=s;
 elsif a='start' then
 insert into inventory_sessions(store,id,name,location,notes,additive) values(s,pid,d->>'name',d->>'location',d->>'notes',(d->>'additive')::boolean);
 elsif a in ('pause','resume','finish') then
 select additive into mode_add from inventory_sessions where store=s and id=sid and status=case when a='resume' then 'paused' else 'active' end;
 if not found then raise exception 'invalid session'; end if;
 if a='finish' then
 for item in select c.*,x.qty as oldqty from inventory_session_counts c join product_variants x on x.store=c.store and x.id=c.variant where c.store=s and c.session=sid loop
 n:=item.qty + case when mode_add then item.oldqty else 0 end;
 update product_variants set qty=n,updated=now() where store=s and id=item.variant;
 insert into inventory_transactions(store,session,product,variant,kind,prev,delta,next,snapshot)
 values(s,sid,item.product,item.variant,'تسوية',item.oldqty,n-item.oldqty,n,item.snapshot);
 end loop;
 update products set version=version+1,updated=now() where store=s and id in(select product from inventory_session_counts where store=s and session=sid);
 end if;
 update inventory_sessions set status=case a when 'pause' then 'paused' when 'resume' then 'active' else 'done' end,
 ended=case when a='finish' then now() end where store=s and id=sid;
 elsif a='save' then
 if exists(select from products where store=s and id=pid and deleted) then raise exception 'deleted'; end if;
 info:=d-'variants'-'price'-'cost'-'id'-'version'-'exported'-'uploaded'-'session'-'shared';
 insert into products(store,id,data,price,cost) values(s,pid,info,nullif(d->>'price','')::numeric,nullif(d->>'cost','')::numeric)
 on conflict(store,id) do update set data=excluded.data,price=excluded.price,cost=excluded.cost,version=products.version+1,updated=now();
 insert into inventory_transactions(store,product,kind,snapshot) select s,pid,case when version=1 then 'إنشاء منتج' else 'تعديل منتج' end,info from products where store=s and id=pid;
 delete from product_variants x where store=s and product=pid and qty=0 and not exists(select from jsonb_array_elements(d->'variants') y where (y->>'id')::uuid=x.id)
 and not exists(select from inventory_session_counts c join inventory_sessions i using(store) where i.id=c.session and c.store=s and c.variant=x.id and i.status<>'done');
 if exists(select from product_variants x where store=s and product=pid and not exists(select from jsonb_array_elements(d->'variants') y where (y->>'id')::uuid=x.id)) then raise exception 'variant in use'; end if;
 for v in select value from jsonb_array_elements(d->'variants') loop
 vid:=(v->>'id')::uuid;
 select * into oldv from product_variants where store=s and id=vid and product=pid;
 b:=coalesce(oldv.qty,0); n:=(v->>'qty')::int;
 if exists(select from inventory_session_counts c join inventory_sessions i using(store) where i.id=c.session and c.store=s and c.variant=vid and i.status<>'done')
 and (v->>'color',v->>'size',v->>'system') is distinct from (oldv.color,oldv.size,oldv.system) then raise exception 'variant in use'; end if;
 insert into product_variants(store,id,product,color,size,system,sku,qty,price,cost,extra)
 values(s,vid,pid,v->>'color',v->>'size',v->>'system',v->>'sku',n,nullif(v->>'price','')::numeric,nullif(v->>'cost','')::numeric,v->'extra')
 on conflict(store,id) do update set color=excluded.color,size=excluded.size,system=excluded.system,sku=excluded.sku,qty=n,price=excluded.price,cost=excluded.cost,extra=excluded.extra,updated=now() where product_variants.product=pid;
 if not found then raise exception 'variant conflict'; end if;
 delete from barcode_variant_links where store=s and variant=vid;
 insert into barcode_variant_links select s,value,vid from jsonb_array_elements_text(v->'codes');
 if not coalesce((d->>'shared')::boolean,false) and exists(select from barcode_variant_links l where l.store=s and l.variant<>vid and (v->'codes') ? l.code) then raise exception 'shared barcode'; end if;
 if b<>n or oldv.id is null then
 insert into inventory_transactions(store,product,variant,barcode,kind,prev,delta,next,snapshot,notes)
 values(s,pid,vid,v->'codes'->>0,case when oldv.id is null then 'إنشاء متغير' else 'تصحيح كمية' end,b,n-b,n,v||jsonb_build_object('name',info->>'name'),d->>'notes');
 end if;
 end loop;
 elsif a in ('count','undo') then
 vid:=(d->>'variant')::uuid;
 change:=(d->>'qty')::int;
 if a='undo' then
 select * into op from inventory_transactions where store=s and id=(d->>'transaction')::bigint and inventory_transactions.kind in ('مسح','إضافة');
 if not found or exists(select from inventory_transactions where store=s and variant=op.variant and id>op.id) then raise exception 'unsafe undo'; end if;
 vid:=op.variant;sid:=op.session;change:=-op.delta;
 elsif change<=0 then raise exception 'invalid quantity';end if;
 select * into strict oldv from product_variants where store=s and id=vid;
 pid:=oldv.product;
 select to_jsonb(oldv)||jsonb_build_object('name',data->>'name') into strict info from products where store=s and id=pid and not deleted;
 if a='count' and nullif(d->>'barcode','') is not null and not exists(select from barcode_variant_links l where l.store=s and l.variant=vid and l.code=d->>'barcode') then raise exception 'invalid barcode';end if;
 if sid is not null then
 if not exists(select from inventory_sessions where store=s and id=sid and status='active') then raise exception 'invalid session';end if;
 select qty into b from inventory_session_counts where store=s and session=sid and variant=vid;
 b:=coalesce(b,0); n:=b+change;
 if a='undo' and n=0 then delete from inventory_session_counts where store=s and session=sid and variant=vid;
 else
 insert into inventory_session_counts values(s,sid,vid,pid,n,info) on conflict(store,session,variant) do update set qty=n,snapshot=info;
 end if;
 else
 b:=oldv.qty;n:=b+change;
 update product_variants set qty=n,updated=now() where store=s and id=vid;
 update products set version=version+1,updated=now() where store=s and id=pid;
 end if;
 kind:=case when a='undo' then 'تراجع' when coalesce(d->>'barcode','')='' then 'إضافة' else 'مسح' end;
 insert into inventory_transactions(store,session,product,variant,barcode,kind,prev,delta,next,snapshot,notes,reversal)
 values(s,sid,pid,vid,coalesce(op.barcode,d->>'barcode'),kind,b,change,n,info,d->>'notes',op.id);
 elsif a in ('archive','delete','upload','bulk','export') then
 if a='export' then
 eid:=k;insert into export_history values(s,eid,d->>'path',d->>'kind',now());
 end if;
 for pid in select value::uuid from jsonb_array_elements_text(d->'ids') loop
 if (a='delete' or (a='archive' and (d->'patch'->>'archived')::boolean)) and exists(select from inventory_session_counts c join inventory_sessions i using(store) where i.id=c.session and c.store=s and c.product=pid and i.status<>'done') then raise exception 'variant in use';end if;
 if a='export' then
 insert into export_items select s,eid,pid,version,(select count(*) from product_variants where store=s and product=pid) from products where store=s and id=pid;
 if d->>'kind'='Shopify' then update products set exported=version where store=s and id=pid;end if;
 elsif a='upload' then update products set uploaded=version where store=s and id=pid and exported=version;
 if not found then raise exception 'export first';end if;
 elsif a='delete' then update products set deleted=true where store=s and id=pid;
 delete from barcode_variant_links where store=s and variant in(select id from product_variants where store=s and product=pid);
 else if (d->'patch') - 'archived' - 'brand' - 'category' <> '{}'::jsonb then raise exception 'invalid patch';end if;update products set data=data||(d->'patch'),version=version+1,updated=now() where store=s and id=pid;end if;
 insert into inventory_transactions(store,product,kind,notes) values(s,pid,a,d->>'kind');
 end loop;
 else raise exception 'unknown';end if;
 update stores set rev=rev+1,updated=now() where id=s;
end $$;
revoke all on function apply_stock from public;
grant execute on function apply_stock to stockscan_client;


create function read_stock(s uuid) returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $$
select jsonb_build_object(
 'store',to_jsonb(t),
 'products',coalesce((select jsonb_agg(p.data||jsonb_build_object('id',p.id,'price',coalesce(p.price::text,''),'cost',coalesce(p.cost::text,''),'version',p.version,'exported',p.exported,'uploaded',p.uploaded,
 'variants',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'color',v.color,'size',v.size,'system',v.system,'sku',v.sku,'qty',v.qty,'price',coalesce(v.price::text,''),'cost',coalesce(v.cost::text,''),'extra',v.extra,
 'codes',coalesce((select jsonb_agg(code) from barcode_variant_links where store=s and variant=v.id),'[]')) order by v.created,v.color,v.size) from product_variants v where v.store=s and v.product=p.id),'[]')) order by p.updated desc)
 from products p where p.store=s and not deleted),'[]'),
 'sessions',coalesce((select jsonb_agg(to_jsonb(i) order by started desc) from inventory_sessions i where store=s),'[]'),
 'counts',coalesce((select jsonb_agg(c) from inventory_session_counts c where store=s),'[]'),
 'logs',coalesce((select jsonb_agg(l) from (select * from inventory_transactions where store=s order by id desc limit 100) l),'[]'),
 'exports',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('items',coalesce((select jsonb_agg(j) from export_items j where j.store=s and j.export=e.id),'[]')) order by stamp desc) from export_history e where store=s),'[]')
) from stores t where t.id=s
$$;
grant execute on function read_stock to stockscan_client;
