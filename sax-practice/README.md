# Sax Practice

A mobile-first web app that helps alto sax players practice every day.
Built with Next.js (App Router) and Tailwind CSS.

## Build progress

- [x] **Step 1:** scaffold, home screen, bottom tabs (Practice, Tuner, Metronome, Plans)
- [ ] Step 2: metronome
- [ ] Step 3: tuner
- [ ] Step 4: practice timer, log, streak, fingering chart
- [ ] Step 5: Plans screen (week 1 free, weeks 2–4 locked)
- [ ] Step 6: Supabase sign-in, PayPal sandbox subscription, webhook, gating
- [ ] Step 7: weeks 1–4 plan content
- [ ] Step 8: deploy to Vercel, test a sandbox purchase, go live

## Running it on your computer

You need Node.js 20 or newer.

```bash
cd sax-practice
npm install      # downloads the libraries the app uses (first time only)
npm run dev      # starts the app at http://localhost:3000
```

### Testing on your phone

1. Make sure your phone and computer are on the same Wi-Fi.
2. Run `npm run dev -- -H 0.0.0.0`.
3. Find your computer's local IP address (for example `192.168.1.20`).
4. On your phone, open `http://192.168.1.20:3000`.

The microphone (needed for the tuner in step 3) only works over HTTPS or on
`localhost`. To test the tuner on a phone, use a Vercel preview deploy or run
`npm run dev -- --experimental-https -H 0.0.0.0`.

## Where things live

| Path | What it is |
| --- | --- |
| `src/app/layout.tsx` | Wraps every page; adds the bottom tab bar |
| `src/app/page.tsx` | Home screen |
| `src/app/<tab>/page.tsx` | One folder per tab (`practice`, `tuner`, `metronome`, `plans`) |
| `src/components/tabs.tsx` | The list of tabs and their icons |
| `src/components/BottomNav.tsx` | The bottom tab bar |
| `src/app/globals.css` | Colours (light and dark mode) |
| `src/app/manifest.ts` | Makes the app installable ("Add to Home Screen") |

## Environment variables

None are needed yet. Step 6 adds PayPal and Supabase keys, and this section
will list them.
