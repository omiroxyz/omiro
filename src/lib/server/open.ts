import "server-only";
import { freeOpen, paidKey } from "@/lib/server/ledger";
import { chargingReady } from "@/lib/server/operator";

/** True when this server can answer chat messages, free and paid: both provider keys and the store with the counters are there. Pages follow this. */
export const chatOpen = () => freeOpen() && paidKey();

/** True when credit can be used for messages now. While it is false the credit page takes no top-ups and no limits; withdrawing never depends on it. */
export const payOpen = async () => chatOpen() && (await chargingReady().catch(() => false));
