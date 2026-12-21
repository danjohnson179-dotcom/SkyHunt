# SKYHUNT — Profile fields on sign-up

Sign-up now requires **full name**, **phone**, **address**, plus **email** and **password**.

## 1. Run SQL in Supabase (required)

1. Open your project at https://supabase.com
2. Go to **SQL Editor** → **New query**
3. Paste the contents of `SUPABASE-PROFILES.sql`
4. Click **Run**

This creates:

- `public.profiles` table (name, phone, address, email, user id)
- Row Level Security so each user only sees their own row
- A trigger that copies sign-up details when an auth user is created

## 2. Deploy the website code

Replace your repo files with this package (or merge the changed files), then push so Vercel redeploys.

Changed files:

- `index.html` — extra sign-up fields
- `auth.js` — validates fields, stores metadata, upserts `profiles`
- `styles.css` — sign-up-only field visibility
- `SUPABASE-PROFILES.sql` — database setup
- `PROFILE-SETUP.md` — this guide

## 3. Test

1. Open the site → **Create account**
2. Fill name, phone, address, email, password
3. After success, in Supabase go to **Table Editor → profiles** and confirm the row

If **Confirm email** is enabled, the profile row is still created by the database trigger when the user is inserted. If confirmation is off, the app also writes the profile immediately after sign-up.

## Privacy note

You are collecting personal data (name, address, phone, email). Update your in-app Privacy / Terms text if needed, and only keep data you actually need.
