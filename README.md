# TotK Bingo

Multiplayer Tears of the Kingdom bingo. See [PLAN.md](PLAN.md) for the design and progress.

## Run locally

    cp .env.example .env.local   # then fill in the Supabase URL and publishable key
    npm install
    npm run dev

Database changes live in `supabase/migrations`; apply them with `supabase db push`.
The admin password is set directly in the database and must never be committed.
