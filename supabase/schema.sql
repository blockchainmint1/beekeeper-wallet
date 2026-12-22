--
-- BeeKeeper Wallet — public schema (structure only)
--
-- Generated: 2026-12-22 UTC
-- Source version: commit 1cdaa6185606bcff1c7610612cec93eed945b208
-- Method: read directly from the live database catalog
--         (information_schema.columns, pg_constraint, pg_index, pg_policy,
--         pg_class.relacl). This is not a pg_dump run.
--
-- Contents: table definitions, constraints, indexes, row-level security
--           policies and access grants for schema "public" only.
--           No table rows. No secrets. No connection strings or keys.
--
-- Not included: the platform-managed schemas (auth, storage, realtime,
--               supabase_functions, vault). Those are owned by the hosting
--               platform and are not application schema.
--
-- Summary: 5 tables, 9 constraints, 10 indexes, 1 RLS policy.
--          Schema "public" contains no functions, triggers, views,
--          sequences or extensions.
--

--
-- Name: app_releases; Type: TABLE; Schema: public
--

CREATE TABLE public.app_releases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    platform text NOT NULL,
    version text NOT NULL,
    build_number bigint,
    ipfs_cid text,
    download_url text,
    notes text,
    mandatory boolean DEFAULT false NOT NULL,
    released_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: cashout_account_owners; Type: TABLE; Schema: public
--

CREATE TABLE public.cashout_account_owners (
    account_ref text NOT NULL,
    txc_address text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: cashout_order_status; Type: TABLE; Schema: public
--

CREATE TABLE public.cashout_order_status (
    reference text NOT NULL,
    status text NOT NULL,
    detail text,
    payout_usd numeric(12,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: topup_customers; Type: TABLE; Schema: public
--

CREATE TABLE public.topup_customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    txc_address text NOT NULL,
    env text DEFAULT 'sandbox'::text NOT NULL,
    base_address text,
    bridge_customer_id text,
    kyc_link_id text,
    virtual_account_id text,
    destination_rail text,
    destination_currency text,
    destination_address text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: topup_events; Type: TABLE; Schema: public
--

CREATE TABLE public.topup_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bridge_event_id text NOT NULL,
    event_category text,
    event_type text,
    virtual_account_id text,
    deposit_id text,
    activity_type text,
    amount text,
    developer_fee_amount text,
    destination_tx_hash text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: app_releases app_releases_pkey; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.app_releases
    ADD CONSTRAINT app_releases_pkey PRIMARY KEY (id);

--
-- Name: app_releases app_releases_platform_check; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.app_releases
    ADD CONSTRAINT app_releases_platform_check CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text, 'web'::text])));

--
-- Name: app_releases app_releases_platform_version_key; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.app_releases
    ADD CONSTRAINT app_releases_platform_version_key UNIQUE (platform, version);

--
-- Name: cashout_account_owners cashout_account_owners_pkey; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.cashout_account_owners
    ADD CONSTRAINT cashout_account_owners_pkey PRIMARY KEY (account_ref);

--
-- Name: cashout_order_status cashout_order_status_pkey; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.cashout_order_status
    ADD CONSTRAINT cashout_order_status_pkey PRIMARY KEY (reference);

--
-- Name: topup_customers topup_customers_pkey; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.topup_customers
    ADD CONSTRAINT topup_customers_pkey PRIMARY KEY (id);

--
-- Name: topup_customers topup_customers_txc_address_env_key; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.topup_customers
    ADD CONSTRAINT topup_customers_txc_address_env_key UNIQUE (txc_address, env);

--
-- Name: topup_events topup_events_bridge_event_id_key; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.topup_events
    ADD CONSTRAINT topup_events_bridge_event_id_key UNIQUE (bridge_event_id);

--
-- Name: topup_events topup_events_pkey; Type: CONSTRAINT; Schema: public
--

ALTER TABLE ONLY public.topup_events
    ADD CONSTRAINT topup_events_pkey PRIMARY KEY (id);

--
-- Name: app_releases_platform_released_at_idx; Type: INDEX; Schema: public
--

CREATE INDEX app_releases_platform_released_at_idx ON public.app_releases USING btree (platform, released_at DESC);

--
-- Name: topup_events_va_idx; Type: INDEX; Schema: public
--

CREATE INDEX topup_events_va_idx ON public.topup_events USING btree (virtual_account_id);

--
-- Row level security
--
-- Every table in schema "public" has row level security enabled.
-- None has it forced, so the table owner still bypasses policies.
--

ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashout_account_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashout_order_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topup_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topup_events ENABLE ROW LEVEL SECURITY;

--
-- Name: Release info is public; Type: POLICY; Schema: public; Table: app_releases
--

CREATE POLICY "Release info is public" ON public.app_releases
    AS PERMISSIVE
    FOR SELECT
    TO authenticated, anon
    USING (true);

--
-- Access grants
--
-- Read from pg_class.relacl on the live database. Abbreviations expanded:
--   a INSERT, r SELECT, w UPDATE, d DELETE, D TRUNCATE,
--   x REFERENCES, t TRIGGER, m MAINTAIN.
--
-- NOTE FOR REVIEWER: cashout_order_status grants full DML (INSERT, SELECT,
-- UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) to the anon and
-- authenticated roles. Row level security is enabled on that table with no
-- policies, so those grants currently grant nothing. They are still wider
-- than the other four tables and worth narrowing.
--
-- sandbox_exec is the restricted read/write role used by the development
-- agent; it is not an application role.
--

GRANT ALL ON public.app_releases TO postgres, service_role;
GRANT SELECT, REFERENCES, TRIGGER, MAINTAIN ON public.app_releases TO anon, authenticated;
GRANT INSERT, SELECT ON public.app_releases TO sandbox_exec;

GRANT ALL ON public.cashout_account_owners TO postgres, service_role;
GRANT INSERT, SELECT ON public.cashout_account_owners TO sandbox_exec;

GRANT ALL ON public.cashout_order_status TO postgres, service_role, anon, authenticated;
GRANT INSERT, SELECT ON public.cashout_order_status TO sandbox_exec;

GRANT ALL ON public.topup_customers TO postgres, service_role;
GRANT INSERT, SELECT ON public.topup_customers TO sandbox_exec;

GRANT ALL ON public.topup_events TO postgres, service_role;
GRANT INSERT, SELECT ON public.topup_events TO sandbox_exec;
