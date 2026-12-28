// Jouer les migrations 021 et 022 sur un VRAI Postgres local (28/12/2026).
//
//     PG_PORT=54399 deno run -A supabase/tests/postgres.ts
//
// POURQUOI. Un faux serveur dit qu'un appel est PARTI, jamais ce que le SQL en
// fait. Et une course entre deux envois ne se prouve qu'avec deux connexions.
// Le serveur doit être LOCAL et accepter `postgres` sans mot de passe : ce
// fichier crée et DÉTRUIT des bases d'essai. Il refuse toute autre adresse que
// 127.0.0.1, exprès.
//
// Client minimal, sans dépendance : connexion locale, requêtes simples.
const e = new TextEncoder(), d = new TextDecoder();
export class Pg {
  c!: Deno.TcpConn; buf = new Uint8Array(0);
  static async ouvrir(db = "postgres", port = Number(Deno.env.get("PG_PORT"))) {
    const p = new Pg(); p.c = await Deno.connect({ hostname: "127.0.0.1", port });
    const s = e.encode(`user\0postgres\0database\0${db}\0\0`), m = new Uint8Array(8 + s.length), v = new DataView(m.buffer);
    v.setInt32(0, m.length); v.setInt32(4, 196608); m.set(s, 8); await p.c.write(m); await p.lire(); return p;
  }
  async octets(n: number) {
    while (this.buf.length < n) {
      const t = new Uint8Array(65536), k = await this.c.read(t); if (k === null) throw new Error("fermé");
      const x = new Uint8Array(this.buf.length + k); x.set(this.buf); x.set(t.subarray(0, k), this.buf.length); this.buf = x;
    }
    const r = this.buf.slice(0, n); this.buf = this.buf.slice(n); return r;
  }
  async lire() {
    const l: (string | null)[][] = []; let err = "";
    for (;;) {
      const h = await this.octets(5), t = String.fromCharCode(h[0]), b = await this.octets(new DataView(h.buffer).getInt32(1) - 4), v = new DataView(b.buffer);
      if (t === "E") err = d.decode(b).split("\0").filter((x) => /^[MCWD]/.test(x)).join(" | ");
      if (t === "D") { let p = 2; const r = []; for (let i = v.getInt16(0); i--;) { const n = v.getInt32(p); p += 4; if (n < 0) r.push(null); else { r.push(d.decode(b.subarray(p, p + n))); p += n; } } l.push(r); }
      if (t === "Z") { if (err) throw new Error(err); return l; }
    }
  }
  async q(sql: string) {
    const s = e.encode(sql + "\0"), m = new Uint8Array(5 + s.length); m[0] = 81; new DataView(m.buffer).setInt32(1, 4 + s.length); m.set(s, 5);
    for (let i = 0; i < m.length;) i += await this.c.write(m.subarray(i)); return await this.lire();
  }
  fermer() { this.c.close(); }
}

// Ce que Supabase fournit et qu'un Postgres nu n'a pas : les rôles, `auth.uid()`,
// et surtout les droits par défaut, qui donnent TOUT à `anon` sur une table neuve.
const R = new URL("../", import.meta.url).pathname;
export const DECOR = `
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; create role authenticated; create role service_role bypassrls; end if; end $$;
create schema auth; create schema extensions; create schema cron; create schema net; create schema supabase_migrations;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role; grant execute on all functions in schema auth to public;
create extension pgcrypto schema extensions;
create table cron.job(jobname text, schedule text, command text);
create function cron.schedule(a text,b text,c text) returns bigint language sql as $$ insert into cron.job values(a,b,c); select 1::bigint $$;
create function cron.unschedule(a text) returns boolean language sql as $$ delete from cron.job where jobname=a; select true $$;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create table public.cron_secrets(nom text primary key, valeur text not null, cree timestamptz default now());`;
export async function neuve(nom: string) {
  const a = await Pg.ouvrir(); await a.q(`drop database if exists ${nom} with (force)`); await a.q(`create database ${nom}`); a.fermer();
  const p = await Pg.ouvrir(nom); await p.q(DECOR);
  for (const f of ["021_scans_acces", "022_scans_chapitres"]) await p.q(await Deno.readTextFile(R + `migrations/${f}.sql`));
  return p;
}
if (import.meta.main) {
  const p = await neuve("essai");
  for (const f of ["021_scans_acces", "022_scans_chapitres"]) await p.q(await Deno.readTextFile(R + `migrations/${f}.sql`));
  console.log("rejouées deux fois :", JSON.stringify(await p.q("select version,name from supabase_migrations.schema_migrations order by 1")), JSON.stringify(await p.q("select * from cron.job")));
  for (const f of ["021_scans_acces", "022_scans_chapitres"]) {
    try { await p.q((await Deno.readTextFile(R + `tests/${f}.test.sql`)).replace(/^\\set.*$/m, "")); console.log("ok", f); }
    catch (e) { console.log("ÉCHEC", f, (e as Error).message); await p.q("rollback"); }
  }
  console.log("reste :", JSON.stringify(await p.q("select count(*) from public.scans_chapitres")));
  p.fermer();
}
