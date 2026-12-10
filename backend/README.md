# AI Portfolio — Backend

FastAPI service behind the AI Portfolio chat. It answers questions about
Noorullah using a Groq LLM, with a local keyword router as the offline
fallback when no API key is configured.

## Run

```bash
pip install -r requirements.txt
uvicorn main:app --reload
```

The server listens on port 8000 by default
(`uvicorn main:app --reload --port 8000` to be explicit).

## Tests

```bash
python -m pytest test_main.py
```

The suite covers the offline keyword router in `main.py`: routing for
projects, skills, experience, ARK AI, the Noor models and greetings,
the history validator, rate limiting, and the LLM fallback paths. The
tests need no API key and no network access — they run against the
local router and a mocked Groq client. `requirements.txt` already
includes `pytest`, so no extra install is needed.

## Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `GROQ_API_KEY` | No | Groq API key. When unset, the server uses the local keyword router in `main.py` instead of the LLM. |
| `FRONTEND_URL` | No | Comma-separated list of allowed frontend origins for CORS. When unset, all origins are allowed (without credentials). |

Put variables in a `.env` file in this directory or export them in the
shell; `main.py` loads `.env` on startup.

## API

### `POST /api/chat`

Request body:

```json
{
  "query": "What projects has Noorullah built?",
  "history": [{ "role": "user", "content": "..." }]
}
```

- `query`: required, 1–2000 characters (blank queries are rejected).
- `history`: optional; the server keeps only the most recent 30 messages
  (within a 12,000-character budget) and discards older ones, so a long
  session is never rejected for history size. Each message is
  `{"role": "user" | "assistant", "content": "..."}` (1–4000 characters).

Returns `{"intent": "...", "ai_text": "..."}`. LLM calls time out after
30 seconds; the frontend gives up after 60 seconds.

Rate limited to **30 requests per minute per IP** (HTTP 429 beyond
that, with a `Retry-After` header) — the endpoint costs Groq quota, so
an open URL must not be hammerable. The limit is in-memory per worker
process; `/health` and `/` are not limited. Behind Render/Cloudflare
the per-visitor address comes from the `CF-Connecting-IP` header (the
socket address is a Render proxy shared by all visitors); locally it
falls back to the connecting address.

### `GET /health`

Liveness check for deploy platforms and uptime monitors. Returns
`{"status": "ok", "llm_configured": true | false}` — only a boolean is
exposed, never the API key. The root endpoint (`GET /`) returns a
greeting instead, so use `/health` for monitoring.

## Knowledge base

Answers are grounded in `knowledge_base.md`, which is loaded into the
system prompt. The prompt is cached (`get_system_prompt` uses
`lru_cache`), so **restart the server after editing
`knowledge_base.md`** for changes to take effect.
