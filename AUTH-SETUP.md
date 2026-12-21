# SKYHUNT — Supabase Accounts Setup Guide

This package adds **Sign in / Sign up / Magic link** authentication to SKYHUNT using Supabase.
Collection data remains on-device for now; you can later sync it to a `profiles` or `collections` table.

---

## 1. Create a Supabase project

1. Go to https://supabase.com → **New project**
2. Name it (e.g. `skyhunt`), set a strong database password, choose a region
3. Wait until the project is ready

## 2. Get your keys

Dashboard → **Project Settings → API**

Copy:

- **Project URL** → e.g. `https://abcdefgh.supabase.co`
- **anon public** key (also called publishable key)

You will put these into Vercel environment variables.  
**Never** put the `service_role` key in the frontend or in GitHub.

## 3. Configure Auth in Supabase

### URL Configuration
Dashboard → **Authentication → URL Configuration**

- **Site URL**: your production Vercel URL  
  e.g. `https://skyhunt.vercel.app`
- **Redirect URLs** (add all of these):
  - `http://localhost:3000/**`   (or whatever port you use locally)
  - `https://*-your-team.vercel.app/**`   (covers preview deployments)
  - `https://your-production-domain/**`

### Email provider
Dashboard → **Authentication → Providers → Email**

- Enable **Email**
- Decide whether you want “Confirm email” on or off for testing
  - For fastest testing: turn **Confirm email** OFF temporarily
  - For production: leave it ON and customise the email templates if you like

### (Optional) Social providers
Enable Google / GitHub later under the same Providers page.  
Callback URL for every provider is always:

```
https://<your-project-ref>.supabase.co/auth/v1/callback
```

## 4. Add environment variables on Vercel

In your Vercel project → **Settings → Environment Variables** add:

| Name                  | Value                          | Environments          |
|-----------------------|--------------------------------|-----------------------|
| `SUPABASE_URL`        | `https://xxxx.supabase.co`     | Production, Preview, Development |
| `SUPABASE_ANON_KEY`   | your anon / publishable key    | Production, Preview, Development |
| `AVIATIONSTACK_API_KEY` | (keep your existing key)     | Production, Preview, Development |

Also keep any other keys you already have.

After saving, **Redeploy** the latest deployment so the new variables are available.

## 5. Push the code to GitHub

1. Unzip the provided package into the root of your existing repository (or create a new one).
2. Commit and push:

```bash
git add .
git commit -m "Add Supabase authentication (sign in / sign up / magic link)"
git push
```

Vercel will automatically redeploy.

## 6. Test

1. Open your Vercel site
2. Click **Sign in** in the top-right
3. Create an account with email + password (or request a magic link)
4. After sign-in you should see your email and a **Sign out** button

If sign-up fails with “Email not confirmed”, either:
- Confirm the email that Supabase sent, or
- Temporarily disable “Confirm email” in the Supabase Auth settings

## Files added / changed

| File              | Purpose                                      |
|-------------------|----------------------------------------------|
| `auth.js`         | Auth logic + UI wiring                       |
| `api/config.js`   | Serves public Supabase URL + anon key safely |
| `index.html`      | Auth button in header + modal markup         |
| `styles.css`      | Auth modal & button styles                   |
| `AUTH-SETUP.md`   | This guide                                   |

Existing Aviationstack flights API and all features continue to work exactly as before.

## Next steps you can take later

- Create a `profiles` table and sync the user’s collection to Supabase Storage / Postgres
- Add Google or GitHub OAuth buttons
- Protect certain features so they require a signed-in user
- Use Supabase Row Level Security so each user can only read/write their own data

---

Questions or issues? Check the browser console for `[SKYHUNT Auth]` messages and the Network tab for `/api/config`.
