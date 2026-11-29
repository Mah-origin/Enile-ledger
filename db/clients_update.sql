BEGIN;

-- 1. Create the login table (uuid key), linked to users, matching the type of users.user_id
DO $$
DECLARE
    uid_type text;
BEGIN
    IF to_regclass('public.clients') IS NOT NULL THEN
        RAISE NOTICE 'public.clients already exists, skipping';
        RETURN;
    END IF;

    SELECT format_type(a.atttypid, a.atttypmod)
      INTO uid_type
      FROM pg_attribute a
     WHERE a.attrelid = to_regclass('public.users')
       AND a.attname = 'user_id'
       AND NOT a.attisdropped;

    IF uid_type IS NULL THEN
        RAISE EXCEPTION 'public.users.user_id was not found';
    END IF;

    EXECUTE format($f$
        CREATE TABLE public.clients (
            client_id     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id       %s          NOT NULL
                                      REFERENCES public.users (user_id) ON DELETE CASCADE,
            email         text        NOT NULL,
            password_hash text        NOT NULL,
            role          text        NOT NULL DEFAULT 'customer',
            created_at    timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT clients_user_id_key UNIQUE (user_id),
            CONSTRAINT clients_role_check CHECK (role IN ('customer', 'employee')),
            CONSTRAINT clients_hash_not_blank CHECK (length(password_hash) > 0)
        )
    $f$, uid_type);
END
$$;

-- 2. Make login emails unique regardless of letter case
CREATE UNIQUE INDEX IF NOT EXISTS clients_email_lower_key
    ON public.clients (lower(email));

-- 3. Lock the table down so password hashes can't be read through Supabase's public API
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clients FROM anon, authenticated;

COMMIT;
