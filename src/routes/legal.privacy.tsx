import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/legal/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy — BeeKeeper Wallet" },
      {
        name: "description",
        content:
          "Privacy policy for the BeeKeeper Wallet. No accounts, no analytics, no tracking — your seed never leaves your device.",
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 prose prose-invert">
      <Link to="/" className="text-sm text-muted-foreground hover:text-foreground no-underline">
        ← Home
      </Link>
      <h1>Privacy Policy</h1>
      <p className="text-sm text-muted-foreground">Draft — last updated June 29, 2026</p>

      <h2>The short version</h2>
      <ul>
        <li>No account. No email. No password reset.</li>
        <li>No analytics, no tracking pixels, no third-party cookies.</li>
        <li>Your seed phrase is encrypted on your own device and never sent anywhere.</li>
      </ul>

      <h2>What stays on your device</h2>
      <p>
        Your BIP39 seed phrase and any optional BIP39 passphrase are encrypted with a key derived
        from your wallet password (PBKDF2-SHA256, 600,000 iterations) and stored in your
        browser's local storage. The unencrypted seed exists only in memory while the wallet is
        unlocked.
      </p>

      <h2>Setting up cash out with VectorPay</h2>
      <p>
        When you set up cash out, BeeKeeper shows VectorPay&apos;s own form (<code>vector-pay.com</code>)
        inside the Cash out window. Your name, email, address and bank sign-in go straight to VectorPay
        under its terms and privacy policy; BeeKeeper never receives them and the form cannot reach your
        wallet. BeeKeeper sends VectorPay your wallet&apos;s private customer ID and its public TEXITcoin
        address, and keeps only your first name, your bank&apos;s name and the last four digits on this
        device so it can show where a cash-out will be paid.
      </p>
      <h2>Your USDC address from TSD Bridge</h2>
      <p>
        Top up can give your wallet a permanent USDC receiving address from TSD Bridge
        (<code>tsd.honest.money</code>), the service that turns USDC into TSD. When you tap &ldquo;Get
        USDC address&rdquo;, your wallet signs a short receiving-only approval on your device with the
        key of its public TSD address, and our server passes that approval (your public TSD address,
        the signed text and the signature) to TSD Bridge. No name, email, identity document or bank
        detail is involved, and the approval cannot spend or move anything. BeeKeeper keeps the pair of
        public addresses, the networks, TSD&apos;s limits and fee, and when TSD last confirmed the address,
        so it can show you the same address again and check it daily. TSD Bridge keeps its own record
        of the address under its terms and privacy policy.
      </p>
      <h2>Buying TSD from a person on Seeds</h2>
      <p>
        Top up can list people selling TSD on Seeds (<code>seeds.honest.money</code>). Loading that list
        sends nothing about your wallet. When you tap a Seeds button, your wallet&apos;s public TSD
        receiving address is added to the link so Seeds can deliver the coins to you. The trade,
        payment and any dispute happen on Seeds under its own terms and privacy policy.
      </p>

      <h2>What we ask the network</h2>
      <p>
        To show balances and broadcast transactions, the app talks to public TEXITcoin
        infrastructure (currently <code>mempool.texitcoin.org</code>). Those servers see your
        addresses and the IP address of your device the same way any blockchain explorer does.
        We do not run those servers and do not log any of those requests on our side.
      </p>

      <h2>Price data</h2>
      <p>
        If TXC price is shown, it is fetched server-side from a public price API. Your wallet
        addresses are not sent with that request.
      </p>

      <h2>Children</h2>
      <p>The app is not directed to children under 13.</p>

      <h2>Contact</h2>
      <p>
        Questions? Reach out through the{" "}
        <a href="https://honest.money" target="_blank" rel="noreferrer">
          honest.money
        </a>{" "}
        community.
      </p>
    </main>
  );
}
