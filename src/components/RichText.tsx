import Link from "next/link";
import { splitMentions } from "@/lib/mention-core";

/** Member-written text with @mentions turned into profile links. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {splitMentions(text).map((p, i) =>
        typeof p === "string" ? p : <Link key={i} href={`/u/${p.username}`} className="font-semibold text-saffron hover:underline">{p.raw}</Link>,
      )}
    </>
  );
}
