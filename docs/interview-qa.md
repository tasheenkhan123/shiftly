# Siftly: interview questions and model answers

Read the model answer out loud, then make it yours (use "I", real names, real numbers). **Bold** = the words an
interviewer listens for. Background for every answer is in [LEARNING_NOTES.md](../LEARNING_NOTES.md).

**30-second pitch:** "Siftly is an AI shopping assistant for India that I built and deployed. You type what you need
and your budget, or paste a screenshot, and it returns the best three **real** products with prices compared across
stores. Gemini understands the request and picks from real Google Shopping listings, and then **my code checks every
pick**: budget, overseas importers, suspicious prices, stock. It's Next.js and TypeScript on Vercel, with Supabase for
accounts and Row Level Security, rate limiting, and unit tests plus a real-search eval."

---

## 1. The product

**Q1. "Isn't this just Gemini plus a Google search?"** (the question you'll get most)
> "Fair question. Gemini and Google Shopping are my **inputs**, not the product, the same way a flight-comparison
> site uses airline data. Each one alone fails in a specific way. **Gemini alone** invents prices and suggests
> products that aren't sold in India. **Google Shopping alone** gave me 40 listings for a Bath & Body Works mist,
> **36 of them overseas importers** at inflated prices, with no idea what my skin type is.
>
> The engineering is the layer in between. First, **understanding**: budget, gift or for me, a new search or a
> follow-up, a screenshot. Second, **the model can only pick listing numbers** from real results, so it can't invent
> a product or a price. Third, **code enforces the rules the model kept breaking**: budget, importers, outlier prices,
> out of stock, and whether a 'gaming PC' really has a graphics card. Fourth, a **setup planner** that searches every
> part first and plans from real prices. Before that, a ₹1 lakh gaming setup came to **₹14,607 with no PC**.
>
> Around that I built accounts with **Row Level Security**, a rate limit that works across servers, **streaming
> progress**, and tests that fail if a rule breaks. And because Gemini and SerpApi sit behind one module each, I
> could swap either one without touching the rest."
- If they push ("but a big company could do this"): "Yes, and that's the point of the project for me: the hard part of
  AI products isn't calling the model, it's **making its output trustworthy**. That's what I practised here."

**Q2. Why did you build this? What problem does it solve?**
> "Shopping in India means checking Amazon, Flipkart, Nykaa and brand sites, each with different prices and offers,
> and generic reviews that don't know your skin type or budget. I wanted one place where you say what you need once
> and get a short, **personal** list of real options with the cheapest trustworthy store."

**Q3. You said your first idea was a single checkout. Why didn't you build that?** (great "scoping" answer)
> "My first idea was one cart across several trusted stores and **one payment**, like a Razorpay checkout. When I
> looked into it, the hard part isn't code. To take one payment and pay several stores, either **I become the seller**
> (the *merchant of record*: stock, GST, returns), or every store has to **sign up with me** with KYC and give me order
> and stock APIs so I can **split the payment** (Razorpay Route does this). Amazon or Nykaa won't give a student's app
> a checkout API. So I built the half that works with public data: finding and comparing. In India the real version
> of my original idea is **ONDC**, an open network where one buyer app can order from many sellers."

**Q4. Who is the user and how do you know it works for them?**
> "Me and people like me: price-conscious shoppers in India who know roughly what they want. I tested with real
> searches across categories, and I wrote an **eval**: real searches with checks like 'every price within budget',
> 'only K-beauty brands for a K-beauty request', 'a gift search learns nothing about me'. 30 of 34 checks passed, and
> the 4 failures were the search API running out of credits mid-run, which I then made the app report honestly."

---

## 2. Architecture

**Q5. Walk me through what happens when I type "sunscreen for oily skin under ₹800".**
> "The chat sends a **POST to `/api/analyze`**. The route handler **validates the input** (length, image size),
> **sanitises** saved preferences before they reach a prompt, and checks the **daily quota** in Postgres. Then the
> orchestrator runs:
> 1. **Understand:** one Gemini call returns JSON: category skincare, budget 800, 'oily skin', a new search, not a
>    gift, plus a few product names worth searching.
> 2. **Search:** SerpApi Google Shopping India, plus the suggested products. Code removes overseas importers,
>    fixes links to https, and flags prices far below the median.
> 3. **Pick:** Gemini gets the **numbered** real listings and returns the best 3 by number, with short reasons.
> 4. **Compare:** for each pick, SerpApi's product page gives every store's price, stock and offers. I show 3-4
>    in-stock stores, cheapest first.
>
> The whole time the server **streams progress lines** (NDJSON), so the UI shows 'Searching…', 'Comparing stores…',
> and the last line is the result."

**Q6. Why stream NDJSON instead of polling or WebSockets?**
> "A search takes 10-30 seconds, so the user needs to see progress. **NDJSON** = one JSON object per line, written as
> work happens, on the **same POST request**. Polling would need a job store and a second endpoint. **Server-Sent
> Events** only work with GET, and my request has a body, sometimes an image. **WebSockets** are two-way and
> long-lived, which is overkill for one request and one answer. The cost: if the connection drops mid-search, the
> result is lost. With polling I could resume."

**Q7. Why one Next.js app instead of a separate backend?**
> "The API is small: one main route. Keeping it as a **route handler** in the same project means one codebase, one
> deploy, shared TypeScript types, and API keys that never leave the server. I'd split it out if the backend grew,
> needed long-running jobs, or another client (a mobile app) needed it."

**Q8. Why did you pin Vercel to Mumbai?**
> "Users and stores are in India, and each search makes several API calls in a row. The default region is in the US,
> so every round trip crossed the world. Running near the users and data cuts that latency."

---

## 3. The AI part

**Q9. How do you stop the model from hallucinating prices or products?**
> "**The model never writes a product or a price.** It receives real listings with numbers and answers with numbers.
> Code maps them back, and a number that doesn't exist is thrown away. Prices come only from the listing, and unknown
> prices show 'Check price'. Everything rule-based (budget, stock, importers, GPU) is checked in code. My rule is
> **the model suggests, the code decides**."

**Q10. What does "the model suggests, the code decides" mean? Give an example.**
> "LLMs are good at judgment ('which of these suits oily skin?') and bad at arithmetic and hard rules. Example: for a
> gaming setup, the model said it picked an 'RTX 3050' PC, but the listing title said **Intel UHD**, which means
> integrated graphics. Now code reads the GPU from the title with regexes and keeps only dedicated-GPU PCs for gaming.
> Another: it budgeted ₹60k for a PC that costs ₹75k+, so the PC silently dropped out. Now code **plans from real
> prices** and enforces the budget."

**Q11. What are hedged requests and why did you use them?**
> "I **measured** Gemini models on my key: some answered in about 1.5 seconds, others took 20+ seconds or returned 503
> 'high demand'. So I call the fastest model first, and if there's no answer in about 4 seconds, I **start a backup
> model in parallel**. The first valid JSON wins and the others are cancelled, with a hard time cap so the whole call
> stays under Vercel's limit. Google described this in 'The Tail at Scale'. The cost: sometimes I pay for two calls.
> I also put a **stable** model first, because preview models can change or disappear without notice."

**Q12. How does personalisation work, and what did you get wrong first?**
> "Preferences are per category (skin type for skincare, shoe size for footwear) and set in a panel or learned from
> chat. At first it remembered everything I said, so one test search saved 'Men' and 'office' to my profile. Now only
> **stable facts** are remembered automatically, and **gift searches** neither use nor change my profile. Every pick
> shows *why* it fits you ('suits oily skin'), so the personalisation is visible, not a black box."

**Q13. How does screenshot search work?**
> "The browser **downsizes** the image first (smaller upload, faster), sends it as a data URL, and Gemini identifies
> the exact product. Then the normal search runs on that product name, so prices still come from real listings and
> not from the model."

---

## 4. Data, security and accounts

**Q14. The Supabase anon key is in the browser. Isn't that a security hole?**
> "No, because of **Row Level Security**. The anon key only says 'this request is from my app'. Postgres checks every
> query against policies like `user_id = auth.uid()`, so a signed-in user can only read and write **their own rows**,
> and guests can't touch the tables at all (`revoke … from anon`). The dangerous key is the **service role** key,
> which skips RLS: it's never in the browser or in this project."

**Q15. How does your rate limit work? Why not just count in memory?**
> "Vercel runs my API on **many short-lived servers**, so an in-memory counter is per server and resets on every cold
> start: someone could get far more than 5. So the count lives in Postgres, in a **`security definer` function**
> (it runs with the owner's rights, so guests can add to their counter without any access to the table). The key is
> an **HMAC** of the user id or IP, so I never store raw IPs and the hashes can't be reversed. If Supabase is
> unreachable, it **falls back** to in-memory counting: weaker, but still some protection. At scale I'd use Redis."

**Q16. How does Google sign-in work?**
> "It's **OAuth**. Siftly asks Supabase to start Google sign-in, the browser goes to Google, the user signs in there,
> and Google redirects back to Supabase with a one-time code. Supabase exchanges it for the user's identity and sends
> them back to Siftly with a session. Siftly never sees the Google password. The redirect URLs are on an
> **allow-list** in Supabase and Google Cloud, otherwise an attacker could have the code sent to their own site."

**Q17. What happens to a guest's saved items when they sign up?**
> "Guests keep chats, saved items and preferences in **localStorage**. On sign-in, I **migrate** them into their
> account and merge them with anything already there (preferences merged key by key, products de-duplicated by
> a product key), so nothing is lost and nothing is duplicated."

---

## 5. Performance and scale

**Q18. A search takes 10-30 seconds. Why, and how would you make it faster?**
> "I measured it: almost all of the time is **waiting on external APIs**. Each Google Shopping call takes about
> 5 seconds, with a median of 7 calls per search (one search plus a store comparison per pick). What I did: run the
> store comparisons **in parallel**, a 30-minute cache, the Mumbai region, hedged Gemini calls, and streaming progress
> so the wait *feels* shorter. Next: show the 3 products as soon as they're picked and fill in store prices as they
> arrive."

**Q19. What breaks first if 10,000 people use it?**
> "**The data source, not my code.** The SerpApi free plan is 250 calls a month, which is about **35 searches**. At
> 10,000 users I'd need a paid plan or partner feeds, and that cost per search would decide the business model
> (affiliate commission per sale, or a paid tier, which is why the 5-a-day limit exists). Second, the in-memory cache
> isn't shared between servers, so I'd move it and the rate limit to **Redis**. Third, Gemini rate limits: a paid
> tier, plus caching the 'understand' step for repeated queries."

**Q20. What would you change about the code itself?**
> "`page.tsx` grew large: chat state, sessions, auth and modals in one file. I'd split it into hooks like
> `useChatSessions` and `useSearch`. I'd add **Playwright end-to-end tests** for sign-in and search, and a **health
> check with alerts**, because my free Supabase project once paused and nothing told me."

---

## 6. Testing

**Q21. How do you test something that depends on an LLM?**
> "Two layers. **Unit tests** (Vitest, 30 tests) run offline: Gemini and SerpApi are replaced with fakes, so they test
> *my* rules: budget enforcement, store ordering, importer filtering, brand matching, gift rules, rate limits. I made
> sure each one **fails when its rule is broken**, otherwise a test proves nothing. Then an **eval**: real searches
> against the running app with outcome checks like 'every price within budget' and 'gaming PC has a dedicated GPU'.
> Unit tests check my code, the eval checks the whole system with a real model."

---

## 7. Behavioural (STAR)

**Q22. Tell me about a hard bug.** → the gaming setup
> **S:** "'Gaming setup under 1 lakh' returned accessories adding up to **₹14,607**, with no PC at all.
> **T:** Use most of the budget on the right parts.
> **A:** I logged the plan and found the model had budgeted ₹60k for an RTX PC that really costs ₹75k+, so nothing
> fit and the PC was **silently dropped**. I reversed the order: search every part first, then plan from **real
> prices**, then code enforces the budget (swap down if over, upgrade if under 85%), and the PC must have a dedicated
> GPU.
> **R:** Setups now use 85-100% of the budget, with tests that fail if the rule breaks. **Lesson:** don't let the
> model do arithmetic, and make missing parts fail loudly."

**Q23. Tell me about a time something broke in production.** → Supabase paused
> **S:** "While reviewing the project, my health script failed with `ENOTFOUND` for my Supabase address.
> **T:** Find out whether it was my network, Supabase, or my project.
> **A:** I narrowed it down one step at a time: `google.com` resolved, `supabase.co` resolved, only my project's name
> didn't exist. That's what a **paused** free project looks like: it pauses after about a week with no activity. So
> sign-in, saved items and history were down on the live site, and the Google button sent people to a dead page.
> **R:** I restored it, added a **daily cron** that touches the database so it can't pause again, and made the
> sign-in dialog say 'accounts are temporarily unavailable' instead of failing badly. **Lesson:** free tiers have
> hidden failure modes, and **monitoring** would have told me before a user did."

**Q24. Tell me about a decision you changed your mind on.** → Tavily to SerpApi
> "My first version used Tavily web search plus Gemini. Results looked fine, but prices were often wrong, because the
> model was reading prices out of text snippets and sometimes guessed. I switched to **SerpApi Google Shopping**, which
> returns structured, real prices per store. It costs credits and the free plan is small, but correct prices are the
> whole point of a shopping app. I kept Tavily only as a clearly labelled fallback for testing."

---

## Before an interview: one-line answers to remember
- **The model suggests, the code decides.**
- **The model picks listing numbers, never prices**, so it can't invent one.
- **Gemini + Google are inputs; the product is the trust layer in between.**
- **RLS** = the database enforces "only your rows"; the anon key is safe, the service role key never ships.
- **Serverless = memory isn't shared**, so the quota lives in Postgres.
- **HMAC the IP**: count users without storing who they are.
- **Hedged requests**: start a backup if the first is slow; first answer wins.
- **NDJSON streaming**: progress and result on one POST.
- **The bottleneck is the data source** (250 SerpApi calls ≈ 35 searches a month), not the code.
- **One checkout across stores is an onboarding problem** (merchant of record, split payments, ONDC), not a coding problem.
- **Measure before optimising**: 7 API calls × ~5 s explains the wait.
