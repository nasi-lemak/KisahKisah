"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Sends a deliberate server error so staff can check reporting on a new deployment. */
export function TestErrorButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="flex items-center gap-3 text-sm">
      <button
        type="button"
        className="chip"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const res = await fetch("/api/admin/test-error", { method: "POST" }).catch(() => null);
          setBusy(false);
          setNote(res?.status === 500 ? "Sent. It should appear below." : `Unexpected response: ${res?.status ?? "network error"}`);
          router.refresh();
        }}
      >
        {busy ? "Sending…" : "Send a test error"}
      </button>
      {note && <span role="status" className="text-muted">{note}</span>}
    </div>
  );
}
