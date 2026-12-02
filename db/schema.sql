-- Nile Ledger PostgreSQL Schema
BEGIN;

CREATE TABLE IF NOT EXISTS public.users (
    user_id SERIAL PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    currency_code VARCHAR(3) NOT NULL DEFAULT 'EGP',
    role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'employee'))
);

-- Authentication credentials are kept separate from the public user profile.
-- The application stores a bcrypt hash here; never store plaintext passwords.
CREATE TABLE IF NOT EXISTS public.clients (
    client_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id INT NOT NULL UNIQUE REFERENCES public.users(user_id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL CHECK (length(password_hash) > 0),
    role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'employee')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS clients_email_lower_key
    ON public.clients (lower(email));

CREATE TABLE IF NOT EXISTS public.employees (
    employee_id SERIAL PRIMARY KEY,
    user_id INT NOT NULL UNIQUE REFERENCES public.users(user_id) ON DELETE CASCADE,
    job_title TEXT NOT NULL,
    department TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.customers (
    customer_id SERIAL PRIMARY KEY,
    user_id INT NOT NULL UNIQUE REFERENCES public.users(user_id) ON DELETE CASCADE,
    company_name TEXT NOT NULL,
    phone TEXT,
    assigned_employee_id INT REFERENCES public.employees(employee_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.categories (
    category_id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

INSERT INTO public.categories (name)
VALUES ('Housing'), ('Food'), ('Transport'), ('Shopping'), ('Entertainment'), ('Savings')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.budgets (
    budget_id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'draft', 'closed')),
    period_start DATE NOT NULL,
    period_end DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS public.budget_items (
    budget_item_id SERIAL PRIMARY KEY,
    budget_id INT NOT NULL REFERENCES public.budgets(budget_id) ON DELETE CASCADE,
    category_id INT NOT NULL REFERENCES public.categories(category_id) ON DELETE RESTRICT,
    planned_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (planned_amount >= 0),
    UNIQUE (budget_id, category_id)
);

CREATE TABLE IF NOT EXISTS public.incomes (
    income_id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    income_type TEXT NOT NULL CHECK (income_type IN ('salary', 'freelance', 'rental', 'other')),
    source_name TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    frequency TEXT NOT NULL CHECK (frequency IN ('monthly', 'weekly', 'one-time')),
    start_date DATE NOT NULL,
    end_date DATE
);

CREATE TABLE IF NOT EXISTS public.expenses (
    expense_id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    category_id INT NOT NULL REFERENCES public.categories(category_id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    expense_date DATE NOT NULL,
    payment_method TEXT NOT NULL,
    description TEXT
);

CREATE TABLE IF NOT EXISTS public.income_statements (
    statement_id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 22.50,
    currency_code VARCHAR(3) NOT NULL DEFAULT 'EGP',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.statement_lines (
    line_id SERIAL PRIMARY KEY,
    statement_id INT NOT NULL REFERENCES public.income_statements(statement_id) ON DELETE CASCADE,
    section TEXT NOT NULL CHECK (section IN ('sales_revenue', 'cost_of_sales', 'operating_expense', 'other_income')),
    description TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    category_id INT REFERENCES public.categories(category_id) ON DELETE SET NULL
);

COMMIT;

