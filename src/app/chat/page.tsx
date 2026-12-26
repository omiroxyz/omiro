import { FullChat } from "@/components/live/HomeBits";
import { PAGES } from "@/config/nav";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("chat", "Chat with a model inside a secure enclave. Your browser checks the enclave first and seals every message to it.");

export default function Page() {
  return (
    <main id="content" className="dark">
      <h1 className="sr">{PAGES.chat}</h1>
      <div className="wrap"><FullChat /></div>
    </main>
  );
}
