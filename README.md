# TotK Bingo

Multiplayer Tears of the Kingdom bingo. See [PLAN.md](PLAN.md) for the design and progress.

## Run locally

    cp .env.example .env.local   # then fill in the Supabase URL and publishable key
    npm install
    npm run dev

Publish to https://totk-bingo.pages.dev with `npm run deploy`.

Database changes live in `supabase/migrations`; apply them with `npx supabase@latest db push --remote`
(without `--remote` it targets the local copy).
The admin password is set directly in the database and must never be committed.

## Test against a private local backend

    npx supabase@latest start -x storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor

It needs Docker. It prints a local URL and publishable key to use in place of the live ones.
