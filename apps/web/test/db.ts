import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseInput, runRules, type ScanReport } from "@okayed/core";
import type { Rpc } from "../lib/upload-api";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = join(here, "../../..");

/** A fresh Postgres with the Supabase shim and every migration in supabase/migrations applied. */
export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(here, "supabase-shim.sql"), "utf8"));
  const dir = join(repoRoot, "supabase/migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, f), "utf8"));
  }
  return db;
}

export async function createUser(db: PGlite, email: string): Promise<string> {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  return id;
}

type Who = { role: "anon" } | { role: "authenticated"; uid: string };

/** Run queries the way PostgREST would for this caller: as the anon/authenticated role with the JWT sub set. */
export async function as<T>(db: PGlite, who: Who, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${who.role}`);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who.role === "authenticated" ? who.uid : ""]);
    return fn(tx);
  });
}

export const user = (uid: string): Who => ({ role: "authenticated", uid });
export const anon: Who = { role: "anon" };

/** Most tests aren't about plan limits: give an organization everything. */
export async function unlimited(db: PGlite, org: string): Promise<void> {
  await db.query("update public.organizations set plan = 'enterprise' where id = $1", [org]);
}

/** Expect a query to fail; returns the error message. */
export async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected the query to fail, but it succeeded");
}

/** supabase-js style rpc() backed by PGlite, called as the anon role (like the upload API). */
export function pgliteRpc(db: PGlite): Rpc {
  return async (fn, args) => {
    try {
      const rows = await as(db, anon, (tx) =>
        tx.query<{ r: unknown }>(`select public.${fn}($1, $2::jsonb, $3::public.scan_source, $4::jsonb) as r`, [
          args.p_token,
          JSON.stringify(args.p_report),
          args.p_source,
          JSON.stringify(args.p_meta ?? {}),
        ]),
      );
      return { data: rows.rows[0]?.r, error: null };
    } catch (e) {
      const err = e as { code?: string; message: string };
      return { data: null, error: { code: err.code, message: err.message } };
    }
  };
}

let cached: ScanReport[] | undefined;
/** Real reports from the failing iOS and Android fixtures. */
export function fixtureReports(): ScanReport[] {
  cached ??= [
    ...parseInput(join(repoRoot, "fixtures/ios-fail")).map((f) => runRules(f)),
    ...parseInput(join(repoRoot, "fixtures/android-fail")).map((f) => runRules(f)),
  ];
  return structuredClone(cached);
}
