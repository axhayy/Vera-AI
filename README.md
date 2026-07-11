# Vera AI

Stateful Express/Node backend for the magicpin AI Challenge.

I built this as a deterministic message engine, not a generic chatbot. The bot first decides whether a trigger is worth sending, then writes short WhatsApp-style copy from the actual merchant/customer/category context it has received. The goal is to sound like a practical operator: specific numbers, one useful recommendation, one easy reply.

## Run

```bash
npm install
npm start
```

The server listens on `http://localhost:8080` and exposes:

- `GET /` - small operator dashboard
- `POST /v1/context`
- `POST /v1/tick`
- `POST /v1/reply`
- `GET /v1/healthz`
- `GET /v1/metadata`

## Before Submitting

Live URL:

```text
https://akshay-vera-ai.vercel.app
```

Contact email configured in `vercel.json`, `.env.example`, and `/v1/metadata`:

```text
akshaykanha31@gmail.com
```

## Design

- Stores pushed category, merchant, customer, and trigger contexts in memory.
- Applies idempotent version handling for `/v1/context`.
- Ranks available triggers by urgency, kind, merchant signals, consent, and actionability.
- Caps proactive sends to the challenge limit of 20 actions per tick.
- Uses trigger-specific composition rules for known scenarios.
- Uses a facts-first generic composer for unseen trigger kinds so fresh judge inputs still produce grounded messages.
- Checks customer opt-in consent before customer-facing outreach.
- Suppresses repeated sends by `suppression_key`.
- Routes canned WhatsApp auto-replies and hostile opt-outs to `end`.
- Moves commitment replies directly into action mode.
- Keeps a small in-memory activity log for local debugging.
- Provides a lightweight dashboard and manual sandbox outside the official judge endpoints.

## Architecture

```text
Judge / simulator
  -> POST /v1/context
     -> src/state.js stores category, merchant, customer, trigger by id + version

Judge / simulator
  -> POST /v1/tick
     -> src/planner.js ranks active triggers
     -> src/composer.js writes grounded WhatsApp copy
     -> returns actions[] with conversation_id, template info, body, CTA, rationale

Judge / simulator
  -> POST /v1/reply
     -> reply router detects auto-replies, opt-outs, commitment, or delay
     -> returns send / wait / end
```

## Why This Matches The Rubric

- **Specificity:** the composer pulls numbers, dates, prices, source citations, active offers, and peer benchmarks from the provided context.
- **Category fit:** each vertical gets its own voice: clinical for dentists, operator-style for restaurants, coaching for gyms, warm-practical for salons, precise for pharmacies.
- **Merchant fit:** messages use owner names, locality, active offers, performance metrics, signals, and conversation history where available.
- **Trigger relevance:** the message starts from the trigger payload and explains why the action matters now.
- **Engagement:** CTAs are intentionally small: draft, send, hold, confirm, or prepare a checklist.
- **Reliability:** no external LLM call is required during judging, so response time stays predictable.
- **Fresh-context handling:** unknown trigger kinds fall back to a facts-first composer instead of a generic template.

## Copy Style

- Short WhatsApp copy, not long assistant prose.
- Every outbound message uses a real fact from the pushed JSON when possible.
- Category voice changes by merchant type: clinical for dentists, operator-style for restaurants, practical for salons, coaching tone for gyms, precise for pharmacies.
- CTAs stay simple: draft it, send it, hold it, confirm it.
- The bot avoids fake claims and generic hype.

## How I Would Explain It

I built this as a deterministic Vera composer. The judge pushes contexts into `/v1/context`; I keep them in memory with version checks. On every tick, I rank triggers instead of blindly sending everything. Then I compose one grounded WhatsApp message using category voice, merchant state, trigger facts, and optional customer consent. I also added reply routing for the known Vera pain points: auto-replies, hostile opt-outs, and intent handoffs.

## Environment

Copy `.env.example` if you want a reminder of deploy-time values. Optional metadata fields:

```bash
TEAM_NAME="Vera AI"
TEAM_MEMBERS="Your Name"
CONTACT_EMAIL="you@example.com"
HOST="0.0.0.0"
PORT="8080"
npm start
```

Use `HOST=0.0.0.0` when deploying on a cloud host that expects the service to bind publicly.

## Local Dashboard

Open this after starting the server:

```text
http://localhost:8080
```

The dashboard is only for me while developing. It shows loaded context counts, recent API activity, and a small manual composer preview once merchants have been pushed into `/v1/context`.

## Local Smoke Test

```bash
npm test
```

The smoke test starts the server, pushes seed contexts, verifies proactive composition,
auto-reply detection, commitment handling, customer consent filtering, unseen trigger fallback,
the 20-action tick cap, the dashboard route, context listing, activity logs, and manual sandbox compose.

## Deploy On Vercel

This project includes `api/index.js` and `vercel.json`, so Vercel can run the Express app as a serverless function.

```bash
npx vercel --prod
```

After deployment, check:

```text
https://your-url.vercel.app/v1/healthz
https://your-url.vercel.app/v1/metadata
```

## Official Judge

In the challenge package, set `BOT_URL` in `judge_simulator.py` to your running server and provide
the LLM provider/key requested by the simulator:

```bash
python3 judge_simulator.py
```

The simulator is only a local anchor. The real evaluation uses fresh contexts, so keep message
generation deterministic and grounded in the pushed JSON rather than hardcoding sample outputs.

## Main Files

- `server.js` - Express app and challenge endpoints
- `src/state.js` - in-memory context store and version handling
- `src/planner.js` - trigger ranking, expiry checks, consent checks, 20-action cap
- `src/composer.js` - merchant/customer message composition and reply handling
- `public/` - tiny local dashboard for inspecting loaded contexts and sample copy
- `tests/smoke_node.js` - local endpoint smoke test
