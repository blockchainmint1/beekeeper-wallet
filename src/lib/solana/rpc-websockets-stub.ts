/**
 * HTTP-only stub for `rpc-websockets`.
 *
 * `@solana/web3.js` constructs a subscription client even for HTTP-only
 * Connection reads. Construction must therefore be inert. Any actual attempt
 * to connect or call the subscription channel still fails loudly. Aliasing
 * the real package also avoids its non-Worker export condition.
 */
export class CommonClient {
  on(_event: string, _listener: (...args: never[]) => void): this {
    return this;
  }

  once(_event: string, _listener: (...args: never[]) => void): this {
    return this;
  }

  off(_event: string, _listener: (...args: never[]) => void): this {
    return this;
  }

  removeListener(_event: string, _listener: (...args: never[]) => void): this {
    return this;
  }

  connect(): never {
    throw new Error("Solana websocket subscriptions are not supported in this wallet");
  }

  close(): void {
    // No connection was opened.
  }

  async call(): Promise<never> {
    throw new Error("Solana websocket subscriptions are not supported in this wallet");
  }
}

export const WebSocket = CommonClient;
export default CommonClient;
