import "server-only";
import { hasSupabaseEnv } from "../env";
import { createAnonClient } from "../supabase/server";
import { accuracyLine } from "./review";

/**
 * The public "caught X of the last Y real rejections" line for the landing page.
 * Aggregates only (accuracy_stats is callable signed out). Null until someone has reported a
 * rejection, or when the database can't be reached: no invented numbers.
 */
export async function publicAccuracyLine(): Promise<string | null> {
  if (!hasSupabaseEnv()) return null;
  try {
    const { data, error } = await createAnonClient().rpc("accuracy_stats", { p_window: 50 });
    if (error) return null;
    return accuracyLine(data as { caught: number; rejections: number });
  } catch {
    return null;
  }
}
