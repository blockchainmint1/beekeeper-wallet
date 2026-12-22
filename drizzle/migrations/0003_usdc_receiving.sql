-- USDC address top-ups through TSD Bridge (protocol tsd-partner-deposit-v1).
-- Server-only: reached through the service role after the wallet signs the
-- request. Each wallet (TXC holder address) gets one permanent USDC landing
-- address that TSD Bridge turns into TSD for that wallet. Only a fully
-- validated "ready" reply from the bridge is ever written here.
CREATE TABLE public.usdc_receiving_addresses (
  owner_address text PRIMARY KEY,
  deposit_address text NOT NULL UNIQUE,
  rails text[] NOT NULL,
  min_usd double precision NOT NULL,
  max_usd double precision NOT NULL,
  fee_bps integer NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  checked_at timestamptz,
  check_failed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.usdc_receiving_addresses FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.usdc_receiving_addresses TO service_role;
-- The address, its owner and its creation time are never updated, so they are not granted.
GRANT UPDATE (rails, min_usd, max_usd, fee_bps, enabled, checked_at, check_failed_at) ON public.usdc_receiving_addresses TO service_role;
ALTER TABLE public.usdc_receiving_addresses ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.usdc_receiving_addresses IS 'One permanent TSD Bridge USDC landing address per wallet (TXC holder address). Lower-case EVM address; never re-pointed. Server-only by design: no client policies.';

CREATE FUNCTION public.prevent_usdc_receiving_repoint() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.owner_address IS DISTINCT FROM OLD.owner_address
     OR NEW.deposit_address IS DISTINCT FROM OLD.deposit_address
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Permanent USDC receiving details cannot be reassigned';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER usdc_receiving_no_repoint BEFORE UPDATE ON public.usdc_receiving_addresses
  FOR EACH ROW EXECUTE FUNCTION public.prevent_usdc_receiving_repoint();

-- Daily ceiling on first-time wallets, counted here before TSD Bridge is contacted
-- (the terms TSD accepted the sister wallets under: 100 per UTC day). One row per
-- wallet per day; a wallet that already holds today's place is let through again.
CREATE TABLE public.usdc_registration_slots (
  day date NOT NULL,
  owner_address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, owner_address)
);
ALTER TABLE public.usdc_registration_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.usdc_registration_slots FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.usdc_registration_slots TO service_role;
CREATE INDEX usdc_registration_slots_created_at_idx ON public.usdc_registration_slots (created_at);
COMMENT ON TABLE public.usdc_registration_slots IS 'First-time USDC address wallets per UTC day; written only by claim_usdc_registration_slot.';

CREATE OR REPLACE FUNCTION public.claim_usdc_registration_slot(p_owner text, p_daily integer, p_minute integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  d date := (now() AT TIME ZONE 'utc')::date;
BEGIN
  IF p_owner IS NULL OR length(p_owner) < 26 OR length(p_owner) > 41
     OR p_daily IS NULL OR p_daily < 1 OR p_minute IS NULL OR p_minute < 1 THEN
    RETURN 'refused';
  END IF;
  -- One claim at a time, so two wallets cannot both take the last place.
  PERFORM pg_advisory_xact_lock(hashtext('usdc_registration_slots'));
  IF EXISTS (SELECT 1 FROM public.usdc_registration_slots WHERE day = d AND owner_address = p_owner) THEN
    RETURN 'ok';
  END IF;
  IF (SELECT count(*) FROM public.usdc_registration_slots WHERE day = d) >= p_daily THEN
    RETURN 'day_full';
  END IF;
  IF (SELECT count(*) FROM public.usdc_registration_slots WHERE created_at > now() - interval '1 minute') >= p_minute THEN
    RETURN 'busy';
  END IF;
  INSERT INTO public.usdc_registration_slots (day, owner_address) VALUES (d, p_owner);
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.claim_usdc_registration_slot(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_usdc_registration_slot(text, integer, integer) TO service_role;

-- Limiter in front of TSD Bridge's shared per-partner allowance: one attempt per
-- wallet per minute, a global number of attempts per minute, and one registration
-- per started attempt.
CREATE TABLE public.usdc_tsd_attempts (
  owner_address text PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  registered boolean NOT NULL DEFAULT false
);
ALTER TABLE public.usdc_tsd_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.usdc_tsd_attempts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.usdc_tsd_attempts TO service_role;
CREATE INDEX usdc_tsd_attempts_started_at_idx ON public.usdc_tsd_attempts (started_at);
COMMENT ON TABLE public.usdc_tsd_attempts IS 'Last TSD Bridge attempt per wallet; written only by claim_usdc_tsd_attempt.';

CREATE OR REPLACE FUNCTION public.claim_usdc_tsd_attempt(p_owner text, p_step text, p_global integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  IF p_owner IS NULL OR length(p_owner) < 26 OR length(p_owner) > 41
     OR p_global IS NULL OR p_global < 1 OR p_step IS NULL OR p_step NOT IN ('nonce', 'register') THEN
    RETURN 'refused';
  END IF;
  -- One claim at a time, so the per-minute allowance cannot be overshot.
  PERFORM pg_advisory_xact_lock(hashtext('usdc_tsd_attempts'));
  IF p_step = 'register' THEN
    -- Allowed once, and only for an attempt this wallet started in the last five minutes.
    UPDATE public.usdc_tsd_attempts SET registered = true
      WHERE owner_address = p_owner AND registered = false AND started_at > now() - interval '5 minutes';
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN CASE WHEN n = 1 THEN 'ok' ELSE 'wait' END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.usdc_tsd_attempts WHERE owner_address = p_owner AND started_at > now() - interval '1 minute') THEN
    RETURN 'wait';
  END IF;
  IF (SELECT count(*) FROM public.usdc_tsd_attempts WHERE started_at > now() - interval '1 minute') >= p_global THEN
    RETURN 'busy';
  END IF;
  INSERT INTO public.usdc_tsd_attempts (owner_address, started_at, registered) VALUES (p_owner, now(), false)
    ON CONFLICT (owner_address) DO UPDATE SET started_at = now(), registered = false;
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.claim_usdc_tsd_attempt(text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_usdc_tsd_attempt(text, text, integer) TO service_role;
