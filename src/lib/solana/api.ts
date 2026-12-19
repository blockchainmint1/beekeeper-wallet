/**
 * Solana RPC access through the same-origin proxy.
 *
 * `@solana/web3.js` is imported lazily inside each function: it pulls in
 * `rpc-websockets`, which has no Worker-compatible export condition, so a
 * static import breaks the SSR/Worker build.
 */
import type { Connection } from "@solana/web3.js";
import { confirmSpend } from "@/lib/security/spend-guard";
import { solanaRpcEndpoint, type SolanaAccount } from "./network";

export interface SolanaTransfer {
  signature: string;
  slot: number;
  blockTime: number | null;
  from: string;
  to: string;
  lamports: number;
  incoming: boolean;
  confirmed: boolean;
}

export interface SolanaSignature {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
}

async function web3() {
  return await import("@solana/web3.js");
}

export async function solanaConnection(): Promise<Connection> {
  const { Connection: Conn } = await web3();
  const endpoint = solanaRpcEndpoint(window.location.origin);
  return new Conn(endpoint, { commitment: "confirmed" });
}

export async function getSolBalance(address: string): Promise<number> {
  const { PublicKey } = await web3();
  const connection = await solanaConnection();
  return await connection.getBalance(new PublicKey(address), "confirmed");
}

export async function getSolSignatures(address: string, limit = 25): Promise<SolanaSignature[]> {
  const { PublicKey } = await web3();
  const connection = await solanaConnection();
  const rows = await connection.getSignaturesForAddress(new PublicKey(address), { limit }, "confirmed");
  return rows.map((row) => ({
    signature: row.signature,
    slot: row.slot,
    blockTime: row.blockTime ?? null,
    err: row.err,
  }));
}

export async function getSolanaHistory(address: string, limit = 25): Promise<SolanaTransfer[]> {
  const { PublicKey } = await web3();
  const connection = await solanaConnection();
  const publicKey = new PublicKey(address);
  const signatures = await connection.getSignaturesForAddress(publicKey, { limit }, "confirmed");
  const rows = await Promise.all(
    signatures
      .filter((row) => !row.err)
      .slice(0, limit)
      .map(async (row) => {
        try {
          const tx = await connection.getParsedTransaction(row.signature, {
            commitment: "confirmed",
            maxSupportedTransactionVersion: 0,
          });
          const instructions = tx?.transaction.message.instructions ?? [];
          for (const instruction of instructions) {
            if (!("parsed" in instruction) || instruction.program !== "system") continue;
            const parsed = instruction.parsed as {
              type?: string;
              info?: { source?: string; destination?: string; lamports?: number };
            };
            if (parsed.type !== "transfer" || !parsed.info?.source || !parsed.info.destination) continue;
            const from = parsed.info.source;
            const to = parsed.info.destination;
            const transfer: SolanaTransfer = {
              signature: row.signature,
              slot: row.slot,
              blockTime: row.blockTime ?? null,
              from,
              to,
              lamports: parsed.info.lamports ?? 0,
              incoming: to === address,
              confirmed: true,
            };
            return transfer;
          }
        } catch (error) {
          throw error;
        }
        return null;
      }),
  );
  return rows.filter((row): row is SolanaTransfer => row !== null);
}

export async function sendSol(
  account: SolanaAccount,
  to: string,
  lamports: bigint,
): Promise<string> {
  if (lamports <= 0n) throw new Error("Enter an amount");
  if (lamports > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Amount is too large");
  await confirmSpend();
  const { Keypair, PublicKey, SystemProgram, Transaction } = await web3();
  const keypair = Keypair.fromSeed(account.privateSeed);
  const connection = await solanaConnection();
  const recipient = new PublicKey(to.trim());
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ recentBlockhash: blockhash, feePayer: keypair.publicKey });
  transaction.add(
    SystemProgram.transfer({
      fromPubkey: keypair.publicKey,
      toPubkey: recipient,
      lamports: Number(lamports),
    }),
  );
  transaction.sign(keypair);
  const signature = await connection.sendRawTransaction(transaction.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  return signature;
}
