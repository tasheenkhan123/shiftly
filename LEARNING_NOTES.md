# Learning Notes: Siftly

My own interview notes for Siftly. Model answers to interview questions are in [docs/interview-qa.md](docs/interview-qa.md).

## Project pitch
Siftly is an AI shopping assistant for India that I built and deployed on Vercel. You describe what you need in plain
words ("sunscreen for oily skin under ₹800", "gaming setup under 1 lakh") or paste a screenshot of a product. Gemini
works out the category, budget, and whether it's for you or a gift; Siftly then searches **real** Google Shopping
India listings (through SerpApi), lets Gemini pick the best ones **only from those real listings**, and code checks
every pick (budget, overseas importers, suspicious prices, out of stock, "is this gaming PC really a gaming PC")
before showing the top 3 with prices compared across stores. Accounts, saved items, history and preferences are
stored in Supabase with Row Level Security; guests get 5 free searches a day.
Stack: Next.js 16 (App Router) + React 19 + TypeScript + Tailwind, Gemini, SerpApi, Supabase (Auth + Postgres),
Vitest, Vercel (Mumbai region).

**Where the idea came from (and why it changed):** I first wanted one cart across several trusted stores with **one
payment** (a Razorpay checkout). That needs every store to sign up with me (KYC, order and stock APIs, shipping,
returns) or me to be the seller myself. Big stores don't give outside apps a checkout API, so I built the part that
*can* be built from public data: finding, comparing and choosing. See "What I'd improve next" for the checkout idea.

## The one-line architecture
```text
Browser (chat UI) ──POST /api/analyze──▶ route.ts: validate input, rate limit (5/day), start metrics
                                           │
                                           ▼
                                  searchOrchestrator
                   ┌───────────────────────┼─────────────────────────┐
                   ▼                       ▼                         ▼
          intent.ts (Gemini)     googleShoppingProvider       setupPlanner (setups only)
          understand request:    SerpApi search → filters →   search every part first,
          budget, gift, image,   Gemini picks real listings   plan from real prices,
          new search/follow-up   → per-store prices + offers  code enforces the budget
                                           │
                     ◀── streams progress lines, then the result (NDJSON) ──
Supabase: sign-in, chats, saved items, preferences, search quota (all with Row Level Security)
```

## Key decisions
| Decision | What I chose | Why | Alternatives |
|---|---|---|---|
| App framework | Next.js 16 App Router; the API is a route handler in the same project | One codebase, one deploy; API keys stay on the server | A separate Express/FastAPI backend (more control, two deploys) |
| Product data | **SerpApi Google Shopping India** (+ "immersive product" for every store's price and offers) | Structured, real prices from Indian stores | Tavily web search (my first version: text snippets, so prices were wrong or invented); scraping Amazon/Flipkart (blocked, against their terms); affiliate APIs (Amazon's needs existing sales) |
| LLM | Gemini (free tier), JSON mode, image input | Free, fast, reads screenshots | OpenAI / Claude (paid); a local model (too slow for a website) |
| Trust boundary | **The model suggests, the code decides** | The model kept breaking hard rules (budget, GPU, made-up picks) | Trusting the model's answer (fast to build, wrong in real tests) |
| How the model picks | It returns **listing numbers** from the real search results, never product names or prices | It can't invent a product or a price; a number that doesn't exist is thrown away | Let the model write the product and price (that's how hallucinated prices happen) |
| Slow / busy models | **Hedged requests**: start the fastest model; if no answer in ~4 s, start a backup in parallel; first valid answer wins; hard time cap | Gemini models are often slow or "high demand" (503) | Retry the same model (waits longer), one model only |
| Which model first | `gemini-3.1-flash-lite` (stable), then `gemini-3-flash-preview` as backup | Measured Dec 2026: ~1.3 s vs ~2.5 s; preview models can be changed or removed | `gemini-3.5-flash` (23-92 s on my key: far too slow) |
| Showing progress | Stream **NDJSON** (one JSON object per line) from the same POST request | The UI shows "Searching…", "Comparing stores…" live; no second endpoint | Polling a job id (more moving parts), Server-Sent Events (GET only), WebSockets (overkill) |
| Accounts + database | Supabase (Auth + Postgres) with **Row Level Security** | Sign-in, Google sign-in and a real database for free; the browser can talk to the DB safely | Firebase (NoSQL), my own auth (easy to get wrong), NextAuth + a separate DB |
| Rate limiting | 5 searches/day per user or IP, counted by a Postgres `security definer` function, keys **HMAC-hashed** | Works across all Vercel servers; no raw IPs stored | Upstash Redis (another service), in-memory only (resets on every cold start; kept as the fallback) |
| Caching | 30-minute in-memory cache of SerpApi answers | Same query twice = no extra paid call | Redis (shared by all servers, costs a service) |
| Setups ("gaming setup under 1 lakh") | Search every part first, **then** plan from real prices; code swaps down if over budget and upgrades if under 85% | The model's guessed prices were far off (₹60k for a PC that costs ₹75k+) | Ask the model for a plan first (that's what broke) |
| Personalisation | Remember only **stable facts** (skin type, shoe size); gift searches never use or change my profile | "Men" and "office" were wrongly remembered from one search | Remember everything (profile gets polluted), remember nothing |
| Hosting region | Vercel functions pinned to Mumbai (`bom1`) | Users and stores are in India: fewer slow round trips | Default US region |
| Out-of-quota fallback | Tavily web search, clearly labelled, only while SerpApi is out of searches | Keeps the site usable for testing | Show an error (honest but useless) |
| Email sign-up | Email confirmation **off**: sign up → signed in straight away → sign out → sign in again | Supabase's built-in email service only sends to the project's own team (2 emails/hour), so confirmation emails never reached anyone else | Keep confirmation on with a custom SMTP server like Resend (the production choice: proves the email is theirs); Google sign-in only |
| Keeping the DB awake | Daily Vercel cron calls `/api/keepalive`, which does one tiny DB write | Free Supabase projects pause after ~1 week with no activity | Remember to open the site weekly (I didn't, and it paused) |

## Concepts and terms
- **Hallucination:** an LLM confidently making things up (a price, a product). Defence here: the model may only choose
  from real listings by number, and code checks the result.
- **Guardrails ("the model suggests, the code decides"):** rules in normal code that check or override the LLM's output.
  Interview line: "LLMs are good at judgment, bad at arithmetic and rules, so rules live in code."
- **JSON mode:** asking the model to reply only in JSON so code can read it. Still validate it: it once returned a
  bare array instead of an object.
- **Hedged requests:** send a backup request if the first is slow, use whichever answers first. Used by Google for
  search ("The Tail at Scale"). Cost: sometimes paying for two calls.
- **NDJSON streaming:** the server writes one JSON object per line as work progresses; the browser reads the stream
  line by line. Like a delivery tracker instead of one final "delivered" message.
- **Row Level Security (RLS):** Postgres rules that decide which **rows** a user may see, e.g. `user_id = auth.uid()`.
  It's why the browser can hold the public "anon" key safely: the database itself refuses other users' rows.
- **GRANT / REVOKE:** table-level permissions (who may touch the table at all). RLS is row-level. Newer Supabase
  projects needed explicit GRANTs: missing ones caused my `42501 permission denied` bug.
- **`security definer` function:** a Postgres function that runs with its owner's rights. Guests can call
  `consume_search_quota` to add 1 to their counter without having any access to the quota table itself.
- **HMAC:** a hash mixed with a secret key. I store `HMAC(ip)`, not the IP: it can't be reversed, and without the
  secret nobody can work out which hash belongs to which IP.
- **Fixed-window rate limit:** count requests per key per 24 h window, reset when the window ends. Alternatives:
  sliding window (smoother), token bucket (allows bursts).
- **Serverless + cold starts:** Vercel runs my API as short-lived functions on many machines. Anything kept in memory
  (cache, in-memory rate limit) is per machine and lost when it shuts down; that's why the quota lives in Postgres.
- **AsyncLocalStorage (Node):** a "per-request backpack" so deep functions can add to this search's metrics (API
  calls, cache hits, time) without passing a metrics object through every function.
- **OAuth (Google sign-in):** Siftly sends you to Google; Google sends you back to Supabase with a code; Supabase swaps
  it for your identity and creates a session. Siftly never sees your Google password. Redirect URLs must be on an
  allow-list, or anyone could catch the code.
- **Unit tests vs evals:** unit tests (Vitest, 30) are offline with fake Gemini/SerpApi and check my rules; the eval
  (`npm run eval`) runs real searches and checks outcomes like "every price within budget". Both are needed: one checks
  my code, the other checks the whole system with a real model.
- **Cron job:** a task that runs on a schedule (`0 3 * * *` = every day at 03:00 UTC).
- **DNS:** turns a name like `xyz.supabase.co` into an IP address. "Name does not exist" means nothing answers at that
  name at all, which is different from a server that answers with an error.
- **Merchant of record / split payments / ONDC** (for the checkout idea): the *merchant of record* is the business
  legally selling to you (charges GST, handles refunds). *Split payments* (e.g. Razorpay Route) take one payment and
  divide it between several sellers' accounts. *ONDC* is India's open network where one buyer app can order from many
  sellers: the real-world version of my original idea.

## Bugs and challenges solved
- **A ₹1 lakh gaming setup came to ₹14,607 (my main STAR story).** Situation: "gaming setup under 1 lakh" returned
  accessories but no PC. Task: use most of the budget on the right parts. Action: logged the
  plan and found the model budgeted ₹60k for an RTX PC that really costs ₹75k+, so no listing fit and the PC was silently
  dropped. Rebuilt the flow: search every part first, plan from real prices, then code enforces the budget (swap down
  if over, upgrade if under 85%), and a setup without its main part fails loudly. Result: setups now use 85-100% of
  the budget and show "total ₹X (₹Y left)", with tests that fail if the budget rule breaks. Lesson: never let the
  model do the arithmetic.
- **"RTX 3050" gaming PC with integrated graphics.** The model's text said RTX; the listing title said Intel UHD. Fix:
  code reads the GPU from the listing title (regexes for RTX/GTX/Radeon RX vs UHD/Iris/Vega), rejects PC cases sold as
  "PCs", and gaming setups keep only dedicated-GPU PCs.
- **Bath & Body Works search showed 36 of 40 results from overseas importers** at inflated prices. Process: printed
  the sources of every listing. Fix: filter known importers (desertcart, ubuy, .ae/.sa stores…), and for brand
  searches query the brand's catalog by product type, which surfaced the official India store at the real ₹999. Also
  matched official stores by the *seller name*, because their titles often omit the brand.
- **Adding `max_price` to SerpApi made results collapse to a handful.** Fix: don't use it; filter by budget in code.
- **Old context leaked into new searches:** details from the previous product carried into an unrelated new search.
  Fix: the intent step decides "new search or follow-up" first, and only follow-ups inherit context.
- **Preferences got polluted:** test perfume searches saved "Men" and "Daily / office" to my profile, though they
  only described those searches. Fix: only stable facts (skin type, shoe size) are remembered automatically, and gift
  searches don't read or write the profile.
- **`42501 permission denied` after sign-in.** RLS policies were right, but the tables had no GRANT for the
  `authenticated` role (newer Supabase projects don't add it). Fix: explicit `grant … to authenticated` and
  `revoke … from anon` in `schema.sql`, plus a friendly error message if it's missing.
- **I almost committed real keys.** My Supabase URL/key ended up in `.env.example`. Caught before pushing: put
  placeholders back and amended the unpushed commit. Lesson: `.env.local` is git-ignored; examples hold placeholders only.
- **A regex `\b` became an invisible backspace character** when code was written through a shell heredoc, so word
  boundaries silently stopped matching. Found by scanning files for control characters. Lesson: escaping changes
  meaning between layers (shell → file → JavaScript).
- **TypeScript: "Pick is not generic".** I named my own type `Pick`, which hid TypeScript's built-in `Pick<T, K>`.
  Renamed it `ListingPick`.
- **Dec 2026: the whole account system was down and nobody noticed (debugging story).** While checking the project,
  my health script failed with `getaddrinfo ENOTFOUND <project>.supabase.co`. Process: is it my internet? `google.com`
  resolved fine. Is it Supabase? `supabase.co` resolved fine. Only my project's own name didn't exist, which is what
  happens when a free Supabase project is **paused** after a week without activity. Effect: sign-in, saved items and
  history were broken on the live site, and the Google button sent users to a "site can't be reached" page. Fixes:
  (1) restore the project in the dashboard, (2) a daily cron that touches the database so it can't pause again,
  (3) the sign-in dialog now says "Accounts are temporarily unavailable" instead of redirecting to a dead page or
  showing a raw "Failed to fetch". Lesson: free tiers have hidden failure modes; a health check would have caught it.
  Follow-up bug: my first keep-alive got `invalid arguments` from the database. My own SQL function checks its input
  (key at least 16 characters, limit at most 1000), and I had sent `"keepalive"` with a limit of 1,000,000. The check
  did its job; I fixed the caller. Lesson: validating input inside the database protects you even from your own code.

## Measured numbers (useful in interviews)
- Searches took ~9-25 s (single product) and ~13-27 s (setups) on SerpApi, median **7 SerpApi calls** per search
  (1 search + store comparisons). Most time is waiting on external APIs (~5 s per Google Shopping call).
- SerpApi free plan: 250 calls/month ≈ only **35 user searches a month**. That's the real scaling limit, not my code.
- Eval: 30 of 34 checks passed; the 4 failures were the SerpApi plan running out mid-run, which led to the honest
  "out of searches" message.
- Gemini model timings (Dec 2026, same prompt): 3.1-flash-lite ~1.3 s, 3-flash-preview ~2.5 s, 3.5-flash-lite 5-8 s
  (with 503s), 3.5-flash 23-92 s.

## What I'd improve next
- **Checkout demo (the original idea):** a Siftly cart across stores, paid once with Razorpay in **test mode**, split
  into one order per store, confirmed by a verified Razorpay **webhook**. Teaches payments, webhook signatures and
  idempotency (never charge twice). Honest limit: a simulation, because real stores aren't connected.
- **Data source:** SerpApi's free plan is the bottleneck. Options: a paid plan, affiliate product feeds (Flipkart,
  Amazon Associates; they also earn a commission), or ONDC as a real multi-seller network.
- **Scale:** move the cache and rate limit to Redis (shared by all servers), add a health check and alerting, show
  products before the store comparison finishes.
- **Code:** `page.tsx` is large; split it into hooks (`useChatSessions`, `useSearch`). Add Playwright end-to-end tests
  for sign-in and search.
