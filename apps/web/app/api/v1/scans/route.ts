import { createAnonClient } from "@/lib/supabase/server";
import { handleScanUpload, type Rpc } from "@/lib/upload-api";
import { appUrl } from "@/lib/env";

/** CLI / GitHub Action upload. Authenticated by an organization API token, not a session. */
export async function POST(request: Request) {
  const supabase = createAnonClient();
  const rpc: Rpc = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  };
  return handleScanUpload(request, rpc, { appUrl: appUrl() });
}
