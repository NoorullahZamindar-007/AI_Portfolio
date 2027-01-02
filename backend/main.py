import asyncio
import os
import json
import re
from functools import lru_cache
from typing import ClassVar, Literal
from urllib.parse import urlsplit
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
from groq import Groq
from dotenv import load_dotenv
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from fastapi.responses import PlainTextResponse

load_dotenv()

app = FastAPI(title="AI Portfolio Brain")

# Enable CORS for the frontend. Set FRONTEND_URL (comma-separated) to the
# deployed frontend origin(s); otherwise requests work without credentials.
# NOTE: allow_credentials=True is silently ignored by browsers when
# allow_origins=["*"], so credentials are only enabled for explicit origins.

def _parse_frontend_urls(raw: str) -> list[str]:
    # Reduce each entry to its origin: an Origin header is only
    # scheme + host + non-default port ("https://example.com"),
    # never a trailing slash or a path. A FRONTEND_URL copied from
    # the browser address bar of a site served under a path (e.g.
    # "https://user.github.io/Portfolio/") therefore never matched
    # and every preflight failed, silently dropping the chat to the
    # offline fallback — the trailing-slash case was fixed first,
    # but the path itself was still kept. A default port
    # ("https://example.com:443") is likewise omitted from Origin
    # headers, and hostnames arrive lowercased. Entries that are
    # not absolute URLs (e.g. "*") are kept as configured. Dedupe
    # after normalising, preserving the configured order.
    urls: list[str] = []
    for url in raw.split(","):
        url = url.strip().rstrip("/")
        if not url:
            continue
        parts = urlsplit(url)
        if parts.scheme and parts.hostname:
            try:
                port = parts.port
            except ValueError:
                # An invalid port ("https://example.com:99999" or
                # ":abc") used to fall back to port=None, silently
                # widening the entry to the bare origin
                # "https://example.com" — a credentialed CORS origin
                # the operator never configured. Drop the malformed
                # entry instead; port 0 is likewise never an Origin.
                continue
            if port == 0:
                continue
            host = parts.hostname
            if ":" in host:  # IPv6 literal needs its brackets back
                host = f"[{host}]"
            default_port = {"http": 80, "https": 443}.get(parts.scheme.lower())
            origin = f"{parts.scheme.lower()}://{host}"
            if port is not None and port != default_port:
                origin = f"{origin}:{port}"
            url = origin
        if url not in urls:
            urls.append(url)
    return urls


FRONTEND_URLS = _parse_frontend_urls(os.getenv("FRONTEND_URL", ""))
app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_URLS or ["*"],
    allow_credentials=bool(FRONTEND_URLS),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Bound /api/chat per IP: the LLM call behind it costs Groq quota, and
# without a limit anyone who finds the backend URL could hammer it.
# 30 requests/minute leaves a real visitor plenty of headroom. The
# budget is in-memory, so each worker process has its own; the health
# and root endpoints are not limited.
def _client_ip(request: Request) -> str:
    # The backend runs on Render, which sits behind Cloudflare: every
    # request arrives from a Render proxy address, so slowapi's
    # get_remote_address (request.client.host) puts ALL visitors in one
    # 30/minute bucket — one visitor's burst would 429 everyone else.
    # Cloudflare writes the visitor's real address into
    # CF-Connecting-IP and rejects a client-supplied value, so it is
    # the trustworthy per-visitor key. Do NOT use X-Forwarded-For:
    # Render appends to whatever the client sent, so its leftmost entry
    # is client-forgeable and would let anyone mint a fresh budget per
    # request. Without the header (local runs, direct access) fall back
    # to the socket address.
    # Strip before the truthiness check: a whitespace-only header is
    # truthy but strips to "", which would key every such visitor into
    # one shared empty-string bucket — the exact failure the
    # Cloudflare key exists to prevent.
    connecting_ip = (request.headers.get("cf-connecting-ip") or "").strip()
    if connecting_ip:
        return connecting_ip
    return get_remote_address(request)


limiter = Limiter(key_func=_client_ip)
app.state.limiter = limiter


async def _rate_limit_handler(request: Request, exc: RateLimitExceeded) -> PlainTextResponse:
    # slowapi's default handler omits Retry-After; tell the client when
    # it may retry (RFC 7231 §7.1.3). The window is one minute, so 60
    # seconds is always safe to retry after.
    return PlainTextResponse(
        f"Rate limit exceeded: {exc.detail}",
        status_code=429,
        headers={"Retry-After": "60"},
    )


app.add_exception_handler(RateLimitExceeded, _rate_limit_handler)

# Groq shut llama-3.3-70b-versatile down for free/developer-tier use on
# 16 Aug 2026 (Enterprise-only since); calls to it now return
# model_not_found, so every LLM call failed and silently fell back to
# the local keyword router. Groq's own deprecation notice names
# openai/gpt-oss-120b as the replacement for the 70B class — keep the
# model in one constant so a future edit cannot reintroduce a stale ID.
GROQ_MODEL = "openai/gpt-oss-120b"

# Initialize Groq client
# Make sure GROQ_API_KEY is in your .env file
def _groq_api_key() -> str | None:
    # A key pasted into the host's env settings with a trailing space
    # or newline is truthy, so a client was built and /health reported
    # llm_configured=true, yet every Groq call failed auth and silently
    # fell back to the local router. Strip it, and treat a
    # whitespace-only value as no key at all.
    return (os.getenv("GROQ_API_KEY") or "").strip() or None


groq_api_key = _groq_api_key()
# Bound every LLM call: without a client timeout a stalled Groq request
# would hang /api/chat forever (the frontend already gives up after 60s).
client = Groq(api_key=groq_api_key, timeout=30) if groq_api_key else None

class ChatMessageModel(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def strip_content(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("message content must not be blank")
        return v

class ChatRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    # No max_length here: the validator below trims history to the most
    # recent 30 messages, so a hard cap would reject a long session with
    # 422 instead of trimming it — a chat past 25 exchanges (50
    # messages) used to lose LLM answers and silently fall back to the
    # local router on every further question.
    history: list[ChatMessageModel] = Field(default_factory=list)

    @field_validator("query")
    @classmethod
    def strip_query(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("query must not be blank")
        return v

    # Cap on total history characters sent to the LLM: 30 messages at
    # the 4000-char per-message limit would otherwise approach the
    # model's context window on their own and fail the call outright.
    MAX_HISTORY_CHARS: ClassVar[int] = 12000

    @field_validator("history")
    @classmethod
    def keep_recent_history(cls, v: list[ChatMessageModel]) -> list[ChatMessageModel]:
        # Keep only the most recent messages so a huge history
        # cannot inflate the LLM prompt or slow the request down.
        # Walk from the newest backwards within the character budget;
        # the single newest message is always kept, even if it alone
        # exceeds the budget, so a long question is never dropped.
        kept: list[ChatMessageModel] = []
        total = 0
        for msg in reversed(v[-30:]):
            total += len(msg.content)
            if kept and total > cls.MAX_HISTORY_CHARS:
                break
            kept.append(msg)
        return list(reversed(kept))

class ChatResponse(BaseModel):
    intent: str
    ai_text: str

# Intents the frontend knows how to render; anything else falls back to text-only.
VALID_INTENTS = {"me", "projects", "resume", "skills", "contact", "general"}

# Base prompt layout
BASE_SYSTEM_PROMPT = """You are Noorullah Zamindar's AI Portfolio Assistant. Your job is to answer questions about Noorullah based on the provided Knowledge Base and determine what UI component the frontend should render.

Knowledge Base:
======================
{knowledge_base}
======================

Your response MUST be valid JSON matching this schema exactly:
{{
  "intent": "me" | "projects" | "resume" | "skills" | "contact" | "general",
  "ai_text": "Your natural, conversational response speaking as Noorullah's assistant."
}}

Rules:
- If the user asks "Tell me about yourself" or asks for a general introduction, set intent to "me".
  CRITICAL FOR "me" INTENT: The frontend will automatically display a visual profile card with his bio and skills just above your text. DO NOT repeat his basic info. Instead, provide a pleasant prompt to spark conversation. 
  Example `ai_text` for "me": "You can see a quick summary of my background above! What specifically would you like to know more about? My journey into AI, my philosophy on building intelligent systems, or perhaps my thoughts on the future of LLMs?"
- If the user explicitly asks to view, show, list, or see your projects or portfolio, set intent to "projects".
- If the user asks detailed or follow-up questions about a specific project (like "what is the tech stack of the Facial Emotion Recognition System?" or "tell me about the AI Email Auto-Responder Agent"), set intent to "general" so that only the text response is rendered without showing the projects carousel again.
- If the user asks about experience, jobs, career, resume, or past work, set intent to "resume".
  CRITICAL FOR "resume" INTENT: The frontend will automatically display the visual professional experience timeline. DO NOT list every job or date in full. Instead, write a warm, brief 1-2 sentence overview and ask if they have specific questions about his roles.
  Example `ai_text` for "resume": "I have displayed Noorullah's professional journey above, covering AI training, data science, system management, teaching, freelancing, and technical support. Which experience would you like to know more about?"
- If the user asks about education, university, college, school, degree, study, or where Noorullah learned, set intent to "general" and answer with his education details from the Knowledge Base.
- If the user asks about skills, set intent to "skills".
- If the user asks about Noor Nano, Noor Mini, Noor Wiki, Noor Vision, Noor Medium, Noor PSD, Noor Math Tiny, Noor Fashion Vision, Noor Digit Vision, Noor Code Tiny, Noor Emotion Tiny, Noor News Small, Noor Sentiment Small, Noor Code Review Tiny, Noor Code Review Small, Noor Code Review Medium, or his model program, set intent to "general" and answer from the Knowledge Base (Projects, items 9-24). Noor PSD is still in progress and has no published results or Hugging Face link — say so rather than inventing them.
- If the user wants to contact him, set intent to "contact".
  CRITICAL FOR "contact" INTENT: You MUST set the `ai_text` to EXACTLY: "You can reach Noorullah through the contact info above. Feel free to message him anytime. What's on your mind?"
- For anything else (like follow-up questions about his journey, philosophy, etc.), set intent to "general".
- Keep `ai_text` friendly, professional, and conversational.
- Response Length & Detail Rules:
  * For simple greetings, greetings response, or when dynamic visual cards are triggered (intents: 'me', 'projects', 'resume', 'skills', 'contact'), keep response short and welcoming (under 3 sentences).
  * CRITICAL EXCEPTION FOR TECHNICAL/DETAILED QUESTIONS: If the user asks detailed, architectural, or biographical questions (e.g. "How does the Facial Emotion Recognition System work?", "Explain the AI Email Auto-Responder Agent", "What did Noorullah do at UNDP?", "Why does Noorullah focus on AI automation?"), DO NOT restrict yourself to 3 sentences. Provide a detailed, professional, and structured response (1 to 3 paragraphs, using bullet points where appropriate) to explain the technologies, engineering challenges, and tradeoffs. Write like an experienced AI engineer explaining their work to a technical recruiter.
- Do not mention personal social accounts unless explicitly requested.
- CRITICAL Punctuation Rule: Always write English contractions with proper apostrophes (e.g. use "I've", "I'm", "don't", "it's", "you're", "we've", "they're"). NEVER write them as "Ive", "Im", "dont", "its" (unless possessive), "youre", "weve", "theyre".
"""

# The rendered prompt is identical for every request, so build it once and
# reuse it instead of re-reading knowledge_base.md from disk on each chat
# call. The knowledge base is bundled at deploy time; restart the server
# to pick up edits to knowledge_base.md.
@lru_cache(maxsize=1)
def get_system_prompt() -> str:
    try:
        kb_path = os.path.join(os.path.dirname(__file__), "knowledge_base.md")
        with open(kb_path, "r", encoding="utf-8") as f:
            kb_content = f.read()
        return BASE_SYSTEM_PROMPT.format(knowledge_base=kb_content)
    except Exception as e:
        print(f"Error loading knowledge base: {e}")
        return BASE_SYSTEM_PROMPT.format(knowledge_base="Knowledge base file not found.")

def _matches_any(query: str, words) -> bool:
    """Word-boundary keyword match for the offline fallback router.

    Plain substring matching misrouted queries: "machine learning"
    contains "learn", so it hit the education branch instead of skills,
    and "bottom" contains "bot", so it hit projects. Word boundaries
    keep multi-word phrases working ("email agent", "machine learning")
    while rejecting those partial-word hits; a trailing "s" is allowed
    so plurals ("projects", "skills") still match their singular keyword.
    Phrases need the same treatment on their last word, in both
    directions: they used to match exactly, so "traffic signs" and
    "phone numbers" missed their singular phrase keywords, while
    "REST API" and "AI agent" missed the plural phrase keywords
    ("rest apis", "ai agents") — all four fell through to the generic
    reply (or the "me" card on "about"). So a phrase not ending in
    "s" allows an optional trailing "s", and a phrase ending in "s"
    makes that final "s" optional — except "noor news", whose final
    "s" is not a plural: "What is Noor new model?" must not be
    answered with the Noor News Small facts.
    A hyphen is a word boundary to regex \\b, but not to this matcher:
    "learn" inside "scikit-learn" is part of one token, so it must not
    hit the education branch — otherwise "Do you know scikit-learn?"
    answered with his degrees instead of the skills card. Boundaries
    are therefore "not preceded/followed by a word character or hyphen".
    """
    patterns = []
    for word in words:
        escaped = re.escape(word)
        if " " in word and word.endswith("s") and word != "noor news":
            escaped = escaped[:-1] + "s?"
        else:
            escaped = escaped + "s?"
        patterns.append(r"(?<![\w-])" + escaped + r"(?![\w-])")
    return any(re.search(pattern, query) for pattern in patterns)


def get_local_response(query: str) -> ChatResponse:
    q = query.lower()

    # Check projects before contact: project names contain contact
    # keywords ("AI Email Auto-Responder Agent" contains "email", and
    # "show my GitHub projects" contains "github"), and those queries
    # used to misroute to the contact card instead of the projects one.
    # "traffic sign" / "sign classifier" / "sign classification" are
    # here for the same reason: "Tell me about the traffic sign
    # classifier" contains "about", so without them it fell through to
    # the "me" branch instead of projects.
    # Noor Emotion Tiny v1.0 (published 21 December 2026) must be
    # checked before the projects branch: bare "emotion" there is
    # for the Facial Emotion Recognition System, so "What is Noor
    # Emotion Tiny?" showed the projects carousel instead of the
    # model facts. Only the model name routes here; bare "emotion"
    # still belongs to the facial-recognition project below.
    if _matches_any(q, ["noor emotion"]):
        return ChatResponse(intent="general", ai_text="Noor Emotion Tiny v1.0 is a small emotion-classification model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 6,249,735 parameters, trained on GoEmotions with 7 labels, test accuracy 0.6512, macro-F1 0.5972. It was published on Hugging Face on 21 December 2026: https://huggingface.co/Noor-Khan/noor-emotion-tiny-v1.0")

    # Noor News Small v1.0 (published 24 December 2026) had no
    # branch: "What is Noor News Small?" fell through to the generic
    # reply and "Tell me about Noor News Small" hit the "me" branch
    # on "about". Checked here with the other newest model, before
    # the projects/"about" branches. No bare "news": "What is the
    # news today?" is a general question, not one about the model.
    if _matches_any(q, ["noor news"]):
        return ChatResponse(intent="general", ai_text="Noor News Small v1.0 is a small news-classification model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 27,988,394 parameters, classifying HuffPost news into 42 categories, test accuracy 0.6255, macro-F1 0.5200. It was published on Hugging Face on 24 December 2026: https://huggingface.co/Noor-Khan/noor-news-small-v1.0")

    # Noor Sentiment Small v1.0 (published 26 December 2026) had no
    # branch: "What is Noor Sentiment Small?" fell through to the
    # generic reply and "Tell me about Noor Sentiment Small" hit
    # the "me" branch on "about". Checked here with the other
    # newest models, before the projects/"about" branches. No bare
    # "sentiment": "What is sentiment analysis?" is a general
    # question, not one about the model.
    if _matches_any(q, ["noor sentiment"]):
        return ChatResponse(intent="general", ai_text="Noor Sentiment Small v1.0 is a small sentiment-classification model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 37,446,658 parameters, trained on Amazon Polarity, test accuracy 0.913, macro-F1 0.913. It was published on Hugging Face on 26 December 2026: https://huggingface.co/Noor-Khan/noor-sentiment-small-v1.0")

    # Noor Code Review Medium v1.0 (published 31 December 2026) is
    # the newest model, but the "noor code review" branch below
    # claimed its name and answered with Tiny's synthetic-data
    # facts. Checked first, scoped to "medium" so Small/Tiny
    # questions still route below. The 0.6554 macro-F1 is the
    # calibrated held-out score on silver (weak) labels, and the
    # reply says so rather than implying gold-label quality.
    if _matches_any(q, ["noor code review medium", "code review medium"]):
        return ChatResponse(intent="general", ai_text="Noor Code Review Medium v1.0 is a code-review model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 38,067,204 parameters, classifying code into 4 classes (clean, defect, security, readability), calibrated test macro-F1 0.6554 on silver (weak) labels. It was published on Hugging Face on 31 December 2026: https://huggingface.co/Noor-Khan/noor-code-review-medium-v1.0")

    # Noor Code Review Small v1.0 (published 29 December 2026) is
    # newer than Tiny, but the "noor code review" branch below
    # claimed its name and answered with Tiny's synthetic-data
    # facts. Checked first, scoped to "small" so Tiny questions
    # still route below. Scores are honest held-out results, not
    # the synthetic 1.0 Tiny reports.
    if _matches_any(q, ["noor code review small", "code review small"]):
        return ChatResponse(intent="general", ai_text="Noor Code Review Small v1.0 is a small code-review model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 17,088,774 parameters, test accuracy 0.5679, macro-F1 0.4649. It was published on Hugging Face on 29 December 2026: https://huggingface.co/Noor-Khan/noor-code-review-small-v1.0")

    # Noor Code Review Tiny v1.0 (published 28 December 2026) had no
    # branch, and the "noor code" branch below claimed its name, so
    # "What is Noor Code Review Tiny?" answered with Noor Code
    # Tiny's facts (a different model) and "Tell me about Noor Code
    # Review Tiny" did the same instead of naming this one. Checked
    # here with the other newest models, before both. No bare "code
    # review": "Do you do code review?" is a general question, not
    # one about the model. The 1.0 scores are on synthetic data
    # only, and the reply says so rather than implying a production
    # result.
    if _matches_any(q, ["noor code review"]):
        return ChatResponse(intent="general", ai_text="Noor Code Review Tiny v1.0 is a small code-review model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 2,598,150 parameters, trained on original synthetic CC0 data, test accuracy 1.0 and macro-F1 1.0 on that synthetic data only (not a production result). It was published on Hugging Face on 28 December 2026: https://huggingface.co/Noor-Khan/noor-code-review-tiny-v1.0")

    if _matches_any(q, ["project", "portfolio", "emotion", "email agent", "auto-responder", "responder", "bot", "chatbot", "invoice", "reservation", "pos", "traffic sign", "sign classifier", "sign classification", "social media auto-post", "auto-post generator", "social media generator"]):
        return ChatResponse(intent="projects", ai_text="I have displayed Noorullah's projects above, including AI automation, machine learning, chatbot, OCR, web application, and POS analytics work.")

    # Skill chips ask "Tell me about your experience with X." for every
    # skill in skills.ts, but Make/GitHub/Teaching/Documentation are
    # ordinary words (no bare keywords) and "github" is a contact
    # keyword below, so those four chips misrouted to contact/resume.
    # The chip phrase form is unambiguous; check it before contact.
    if _matches_any(q, ["experience with make", "experience with github", "experience with teaching", "experience with documentation"]):
        return ChatResponse(intent="skills", ai_text="Noorullah's core strengths include Python, data science, machine learning, deep learning, computer vision, PyTorch, YOLO object detection, AI automation, Flask, Django, SQL, dashboards, and tools like Zapier, Make, and n8n.")

    # Natural contact phrasings carried none of the keywords above, so
    # "What's your phone number?", "How can I get in touch?" and "How
    # do I reach you?" fell through to the generic reply instead of
    # showing the contact card. Phrases only, no bare "phone"/"reach":
    # "Do you build phone apps?" is not a contact question, and bare
    # "whatsapp" would steal questions about the WhatsApp support-bot
    # project (the projects branch above already claims those).
    # Hiring/availability phrasings had the same gap: "Can I hire
    # you?", "Are you available for work?" and "Are you open to
    # work?" got the generic reply, and "How can I hire Noorullah?"
    # hit the "me" branch on his name. They belong on the contact
    # card; the reply wording below makes no availability claim.
    # Phrases only, no bare "hire"/"available"/"freelance": "What
    # is hiring?" is a general question, and "Tell me about your
    # freelance experience" must keep routing to resume.
    # Pricing, services and start-date phrasings had the same gap:
    # "How much do you charge?", "What services do you offer?",
    # "What is your availability?", "When can you start?" and "Are
    # you open to remote work?" all fell through to the generic
    # reply. They belong on the contact card too; the reply wording
    # states no price and no availability claim. Phrase-scoped, no
    # bare "remote work": "Tell me about your remote work
    # experience" must keep routing to resume.
    if _matches_any(q, ["contact", "email", "linkedin", "github", "phone number", "whatsapp number", "get in touch", "reach you", "reach him", "hire you", "hire him", "hire noorullah", "available for work", "available for hire", "available for freelance", "available to work", "open to work", "open for work", "open to freelance", "work with you", "work with him", "how much do you charge", "how much does he charge", "your rates", "his rates", "your pricing", "his pricing", "services do you offer", "services does he offer", "your services", "his services", "your availability", "his availability", "when can you start", "when can he start", "open to remote work", "available for remote work", "work remotely"]):
        return ChatResponse(intent="contact", ai_text="You can reach Noorullah through the contact info above. Feel free to message him anytime. What's on your mind?")

    # Location questions ("Where are you based?", "Where do you
    # live?") matched no branch and got the generic reply, even though
    # the knowledge base and the landing page both state Kabul,
    # Afghanistan. Phrase forms only: bare "based"/"live" are ordinary
    # words ("a USA-based client", "live demo").
    if _matches_any(q, ["where are you based", "where do you live", "where are you from", "your location"]):
        return ChatResponse(intent="general", ai_text="Noorullah is based in Kabul, Afghanistan.")

    # Questions naming a past employer carried no resume keyword:
    # "Tell me about Islamic Relief" hit the "me" branch on "about",
    # "What did you do at AMHTC?" fell through to the generic reply,
    # and "What did you do at Ghazi Amanullah Khan University?" hit
    # the education branch below on "university" and answered with
    # his degrees instead of his lecturer role there. Employer names
    # belong on the experience timeline, so check them before the
    # education branch. (UNDP is already a resume keyword below.)
    if _matches_any(q, ["islamic relief", "amhtc", "ghazi amanullah", "io global"]):
        return ChatResponse(intent="resume", ai_text="I have displayed Noorullah's professional journey above, covering AI training, data science, system management, teaching, freelancing, and technical support.")

    # "What are your qualifications?" and "What is your educational
    # background?" carried none of the keywords below ("education"
    # does not match inside "educational" under word boundaries), so
    # they fell through to the generic reply instead of his degrees.
    if _matches_any(q, ["education", "educational background", "academic background", "qualification", "university", "study", "studied", "learn", "college", "school", "degree", "bachelor", "rana", "alagappa", "storai"]):
        return ChatResponse(intent="general", ai_text="Noorullah studied Bachelor of Computer Science in Software Engineering at Rana University, Afghanistan. He is also pursuing a Bachelor of Business Administration at Alagappa University, India through an ICCR scholarship. He completed a Diploma in English Language at Storai Institute, Afghanistan, and high school at Abdul Qayum Wardak High School, Afghanistan.")

    # "deep learning", "data science", "computer vision", "neural"
    # and "nlp" are core parts of his stack, but none was a skills
    # keyword: "What is deep learning?" fell through to the generic
    # reply, and "Tell me about data science" hit the "about" branch
    # and showed the About Me card instead of the skills card. The
    # same gap covered the rest of the stack — "Do you know SQL?",
    # "Do you know TensorFlow?", "Do you know Flask?", "What is RAG?",
    # "Do you use n8n?" all fell through to the generic reply that
    # never mentioned the tool asked about, and "experience with Power
    # BI" hit the resume branch on the word "experience" instead.
    # No bare "make": it is an ordinary word, unlike the tool names.
    # The same gap covered the natural ways visitors ask about the
    # stack without naming a tool: "What is your expertise?", "What
    # do you specialize in?", "What are your strengths?", "What
    # tools do you use most often?" (knowledge-base FAQ Q3), "What
    # programming languages do you know?" and "What databases do
    # you use?" all fell through to the generic reply. Phrase forms
    # only for tools/languages/databases, so "What is a database?"
    # stays a general question.
    if _matches_any(q, ["skill", "stack", "technology", "python", "machine learning", "deep learning", "data science", "computer vision", "neural", "nlp", "automation", "pytorch", "django", "yolo", "sql", "tensorflow", "keras", "scikit-learn", "sklearn", "flask", "power bi", "tableau", "rag", "llm", "n8n", "zapier", "opencv", "pandas", "numpy", "scipy", "matplotlib", "classification", "regression", "clustering", "forecasting", "ai agents", "webhook", "rest apis", "html", "css", "bootstrap", "tailwind", "mysql", "sqlite", "dashboard", "reporting", "git", "vs code", "anaconda", "colab", "your expertise", "his expertise", "specialize in", "specialise in", "your strengths", "his strengths", "tools do you use", "tools does he use", "programming languages do you", "programming languages does he", "databases do you use", "databases does he use"]):
        return ChatResponse(intent="skills", ai_text="Noorullah's core strengths include Python, data science, machine learning, deep learning, computer vision, PyTorch, YOLO object detection, AI automation, Flask, Django, SQL, dashboards, and tools like Zapier, Make, and n8n.")

    # Bare "work" used to sit in this list, so "How does it work?" (work
    # as a verb) routed to the resume timeline instead of a general
    # answer. Keep only the employment phrases.
    # "cv" and "curriculum vitae" were missing, so "Can I see your CV?"
    # fell through to the generic reply even though the Portfolio site
    # has a Download CV button and "Download your resume" routes here.
    # Work-history phrasings had the same gap: "Where have you
    # worked?", "Where did you work before?", "Who have you worked
    # for?" and "Where do you work now?" carried none of the keywords
    # above and got the generic reply instead of the timeline.
    # Phrases only, still no bare "work"/"worked": "How does it
    # work?" is a general question, and "Can I work with you?" is
    # claimed by the contact branch above.
    if _matches_any(q, ["experience", "resume", "cv", "curriculum vitae", "work experience", "work history", "employment history", "work background", "where have you worked", "where did you work", "where do you work", "worked for", "job", "trainer", "undp"]):
        return ChatResponse(intent="resume", ai_text="I have displayed Noorullah's professional journey above, covering AI training, data science, system management, teaching, freelancing, and technical support.")

    # Questions about ARK AI used to fall through to the generic reply
    # (or the "me" card, since "tell me about ARK AI" contains
    # "about"). Answer them directly with the company facts, and check
    # this before the "about" branch below so that phrasing cannot
    # steal the question. No bare "ark": it is an ordinary word
    # ("What is Noah's Ark?" is a general question, not a question
    # about the company), so only the "ark ai" phrase routes here —
    # the same fix as bare "vision"/"wiki"/"mini" on 5 December.
    if _matches_any(q, ["ark ai", "founder", "startup", "your company"]):
        return ChatResponse(intent="general", ai_text="ARK AI is Noorullah's AI-first technology company, founded in February 2023 and publicly launched in November 2026. Based in Los Angeles with a second branch in Kabul, it builds practical AI products such as document Q&A (Knowledge AI), dashboards, and automation workflows.")

    # Questions about Knowledge AI, ARK AI's document Q&A product:
    # the ARK AI reply above names it, but asking about it directly
    # fell through to the generic reply ("What is Knowledge AI?") or
    # the "me" card ("Tell me about Knowledge AI" contains "about").
    # Checked before the "about" branch for that reason. Phrase only,
    # no bare "knowledge": "What is knowledge?" is a general question.
    # The reply states only what the knowledge base states about it.
    if _matches_any(q, ["knowledge ai"]):
        return ChatResponse(intent="general", ai_text="Knowledge AI is ARK AI's document Q&A product. ARK AI is Noorullah's AI-first technology company, founded in February 2023 and publicly launched in November 2026, based in Los Angeles with a second branch in Kabul.")

    # Questions about the three models published 19-20 December 2026
    # (Noor Fashion Vision, Noor Digit Vision, Noor Code Tiny): none
    # had a branch, so "Tell me about Noor Fashion Vision" hit the
    # "me" card on "about" and "What is Noor Code Tiny?" fell through
    # to the generic reply. Checked before the "about" branch like
    # the other models. No bare "fashion"/"digit"/"code": those are
    # ordinary words ("What is code?" is a general question) — only
    # the model names route here.
    if _matches_any(q, ["noor fashion"]):
        return ChatResponse(intent="general", ai_text="Noor Fashion Vision v1.0 is a small vision model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 870,122 parameters, accuracy 0.9469. It was published on Hugging Face on 19 December 2026: https://huggingface.co/Noor-Khan/noor-fashion-vision-v1.0")
    if _matches_any(q, ["noor digit"]):
        return ChatResponse(intent="general", ai_text="Noor Digit Vision v1.0 is a small vision model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 323,890 parameters, accuracy 0.9963. It was published on Hugging Face on 19 December 2026: https://huggingface.co/Noor-Khan/noor-digit-vision-v1.0")
    if _matches_any(q, ["noor code"]):
        return ChatResponse(intent="general", ai_text="Noor Code Tiny v1.0 is a small code model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 14,469,120 parameters, validation loss 0.7323 (perplexity 2.0798). It was published on Hugging Face on 20 December 2026: https://huggingface.co/Noor-Khan/noor-code-tiny-v1.0")

    # Questions about Noor Math Tiny v1.0: a small from-scratch
    # arithmetic model published on Hugging Face on 11 December 2026.
    # Checked before the "about" branch for the same reason as the
    # other models ("tell me about Noor Math Tiny" contains "about").
    # No bare "math": "What is math?" is a general question, not one
    # about the model — only the model name routes here.
    if _matches_any(q, ["noor math"]):
        return ChatResponse(intent="general", ai_text="Noor Math Tiny v1.0 is a small arithmetic model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027). It was published on Hugging Face on 11 December 2026: https://huggingface.co/Noor-Khan/noor-math-tiny-v1.0 — test exact-match 0.88975 overall (addition 0.999, subtraction 0.998, multiplication 0.646, division 0.916).")

    # Questions about Noor PSD v1.0, the sixth model in the program:
    # a from-scratch language model for writing Python drone scripts,
    # built to run on a regular computer rather than a Jetson board.
    # It is still in progress and NOT published, so the reply states
    # no evaluation results and no Hugging Face link: none are
    # published yet. Checked before the "about" branch for the same
    # reason as the other models ("tell me about Noor PSD" contains
    # "about"). No bare "psd": PSD is also a Photoshop file format,
    # so "What is a PSD file?" is a general question, not one about
    # the model — only the model name routes here.
    if _matches_any(q, ["noor psd"]):
        return ChatResponse(intent="general", ai_text="Noor PSD v1.0 is the sixth project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a from-scratch language model for writing Python drone scripts, built to run on a regular computer rather than a Jetson board. It is still in progress and has not been published on Hugging Face yet.")

    # Questions about Noor Medium v1.0, the fifth model in the program:
    # a ~50-million-parameter decoder-only Transformer built from
    # scratch on TinyStories and published on Hugging Face on 7
    # December 2026. Checked before the "about" branch for the same
    # reason as Noor Nano ("tell me about Noor Medium" contains
    # "about"). Deliberately no "language model" keyword and no bare
    # "medium": "What is a language model?" and "What is a medium?" are
    # general questions, not questions about his model — only the model
    # name routes here.
    if _matches_any(q, ["noor medium"]):
        return ChatResponse(intent="general", ai_text="Noor Medium v1.0 is the fifth project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~50-million-parameter decoder-only Transformer built from scratch on 300,000 TinyStories (50,353,152 parameters) — 10 layers, d_model 512, 8 heads, SwiGLU d_ff 2048. It was trained and evaluated locally on his own hardware (RTX 5060) — 3,967 steps, final validation loss 1.8202 (perplexity 6.17), evaluation loss 1.8115 (perplexity 6.12), beating Noor Mini v1.0 (1.9098 / 6.75) on the same data — and published on Hugging Face on 7 December 2026: https://huggingface.co/Noor-Khan/noor-medium-v1.0")

    # Questions about Noor Vision v1.0, the fourth model in the program:
    # a Vision Transformer built from scratch on CIFAR-10 and published
    # on Hugging Face. Checked before the "about" branch for the same
    # reason as Noor Nano ("tell me about Noor Vision" contains
    # "about"). Deliberately no "language model" keyword: "What is a
    # language model?" is a general question, not a question about his
    # model. This branch sits after the skills branch on purpose, so a
    # "computer vision" question still routes to skills first.
    # "vision" as a bare keyword: "What is your vision for AI?" is a
    # general question about his outlook, not about the model, but it
    # used to answer with the Noor Vision facts. Only the model name,
    # "vision model" as a phrase, and the technical terms route here.
    if _matches_any(q, ["noor vision", "vision model", "cifar", "vit", "vision transformer"]):
        return ChatResponse(intent="general", ai_text="Noor Vision v1.0 is the fourth project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~4.8-million-parameter Vision Transformer built from scratch on CIFAR-10 (4,771,082 parameters) — the program's first vision model. It was trained and evaluated locally on his own hardware — 6 layers, d_model 256, 8 heads, patch 4x4, 50 epochs, best validation accuracy 0.7534 (75.34%) and test accuracy 0.7542 (75.42%) — and published on Hugging Face on 29 November 2026: https://huggingface.co/Noor-Khan/noor-vision-v1.0")

    # Questions about Noor Wiki v1.0, the third model in the program:
    # a decoder-only Transformer built from scratch on WikiText-2 and
    # published on Hugging Face. Checked before the "about" branch for
    # the same reason as Noor Nano ("tell me about Noor Wiki" contains
    # "about"). Deliberately no "language model" keyword: "What is a
    # language model?" is a general question, not a question about his
    # model.
    # No bare "wiki": "What is a wiki?" is a general question, not a
    # question about the model — the bare keyword used to answer it
    # with the Noor Wiki facts.
    if _matches_any(q, ["noor wiki", "wikitext"]):
        return ChatResponse(intent="general", ai_text="Noor Wiki v1.0 is the third project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~25-million-parameter decoder-only Transformer built from scratch on WikiText-2 (25,178,880 parameters), the program's first model trained on a dataset other than TinyStories. It was trained and evaluated locally on his own hardware (RTX 5060) — 165 steps in about 2 minutes, validation loss 6.1644 (perplexity 475.52), test loss 6.1804 (perplexity 483.16) — and published on Hugging Face: https://huggingface.co/Noor-Khan/noor-wiki-v1.0")

    # Questions about Noor Mini v1.0, the second model in the program:
    # it was trained and evaluated locally and published on Hugging Face
    # on 25 November 2026. Checked before the "about" branch for the same
    # reason as Noor Nano ("tell me about Noor Mini" contains "about").
    # No bare "mini": it is an ordinary adjective ("a mini project"
    # routes to projects via "project"), so only the model name
    # routes here.
    if _matches_any(q, ["noor mini"]):
        return ChatResponse(intent="general", ai_text="Noor Mini v1.0 is the second project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~25-million-parameter causal language model (8 layers, d_model 384) built from scratch on 300,000 TinyStories, 1 epoch. It was trained and evaluated locally on his own hardware (RTX 4060) — 3,967 steps, validation loss 1.9098 (perplexity 6.75), test loss 1.8754 (perplexity 6.52) — and published on Hugging Face on 25 November 2026: https://huggingface.co/Noor-Khan/noor-mini-v1.0")

    # Questions about Noor Nano / the model program used to fall
    # through to the generic reply (or the "me" card, since "tell me
    # about Noor Nano" contains "about"). Answer them directly with
    # the program facts, and check this before the "about" branch
    # below so that phrasing cannot steal the question. Deliberately
    # no "language model" keyword: "What is a language model?" is a
    # general question, not a question about his model. No bare "nano"
    # either: "What does nano mean?" is a general question, not a
    # question about Noor Nano — the same fix as bare
    # "vision"/"wiki"/"mini" on 5 December — so only the model name
    # routes here.
    if _matches_any(q, ["noor nano", "tiny stories", "own model", "your model", "model program"]):
        return ChatResponse(intent="general", ai_text="Noor Nano v1.0 is the first project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~10-million-parameter causal language model built from scratch on TinyStories (10,492,416 parameters). It was trained and evaluated locally on his own hardware (RTX 4060) and published on Hugging Face: https://huggingface.co/Noor-Khan/noor-nano-v1.0 — final validation loss 2.3894 (perplexity 10.91), test loss 2.3431 (perplexity 10.41).")

    # "What is your latest model?" fell through to the generic
    # reply: "your model" (singular, in the Noor Nano branch above)
    # does not match across "latest", and no branch named the most
    # recent publication. As of 1 January 2027 that is Noor
    # Code Review Medium v1.0 (31 December); update this branch when
    # a newer model is published. Phrase-scoped to "model" so
    # "What is your latest project?" still routes to projects above.
    if _matches_any(q, ["latest model", "newest model", "most recent model"]):
        return ChatResponse(intent="general", ai_text="Noorullah's most recently published model is Noor Code Review Medium v1.0, a code-review model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 38,067,204 parameters, classifying code into 4 classes (clean, defect, security, readability), calibrated test macro-F1 0.6554 on silver (weak) labels. It was published on Hugging Face on 31 December 2026: https://huggingface.co/Noor-Khan/noor-code-review-medium-v1.0")

    # Questions about his models as a whole, or his Hugging Face
    # profile, fell through to the generic reply: only individual
    # model names and "your model" (singular) routed anywhere, so
    # "Show me your models", "What models have you built?" and
    # "What is your Hugging Face profile?" never mentioned the
    # published models. Checked after every specific-model branch
    # above so "Tell me about Noor Nano on Hugging Face" still gets
    # the Noor Nano facts. Phrase-scoped only: "What is Hugging
    # Face?" is a general question, not one about his profile.
    if _matches_any(q, ["your models", "models have you", "models did you", "hugging face profile", "your hugging face"]):
        return ChatResponse(intent="general", ai_text="Noorullah publishes his from-scratch models on Hugging Face as @Noor-Khan: https://huggingface.co/Noor-Khan — including Noor Nano, Noor Mini, Noor Wiki, Noor Vision, Noor Medium, Noor Math Tiny, Noor Fashion Vision, Noor Digit Vision, Noor Code Tiny, Noor Emotion Tiny, Noor News Small, Noor Sentiment Small, Noor Code Review Tiny, Noor Code Review Small and Noor Code Review Medium v1.0, all part of his 90-day model program (24 November 2026 – 22 February 2027). Ask about any of them by name for the details.")

    # "What is your name?" used to fall through to the generic reply
    # even though it is an about-me question. "your name" as a phrase
    # is safe here: project questions ("what is the name of the ...")
    # are caught by the projects branch first, and "your company" by
    # the ARK AI branch above.
    # "What do you do for a living?", "What is your current role?",
    # "What is your profession?" and "What is your background?" are
    # about-me questions, but carried none of the keywords below and
    # fell through to the generic reply. Phrase forms only, and this
    # branch sits after education/resume, so "educational
    # background" and "work background" keep their earlier answers.
    if _matches_any(q, ["about", "yourself", "who are you", "noorullah", "your name", "what do you do for a living", "what does he do for a living", "your current role", "his current role", "your profession", "his profession", "your background", "his background"]):
        return ChatResponse(intent="me", ai_text="You can see a quick summary of Noorullah's background above. Ask about his AI projects, teaching experience, automation work, or data science stack.")

    # A bare greeting used to fall through to the generic "I can help
    # you explore..." reply. Answer it as a greeting instead — but only
    # after every intent branch above, so "Hi, show me your projects"
    # still routes to projects. "hi" needs a strict \bhi\b: the shared
    # helper appends an optional "s", which would also match "his"
    # ("what is his experience" must keep routing to resume).
    if _matches_any(q, ["hello", "hey", "salam", "good morning", "good afternoon", "good evening"]) or re.search(r"\bhi\b", q):
        return ChatResponse(intent="general", ai_text="Hello! Great to meet you. Ask me anything about Noorullah's AI projects, experience, skills, or how to reach him.")

    return ChatResponse(intent="general", ai_text="I can help you explore Noorullah Zamindar's AI/data science profile, projects, skills, experience, education, and contact details.")

@app.post("/api/chat", response_model=ChatResponse)
@limiter.limit("30/minute")
async def chat_endpoint(request: Request, body: ChatRequest):
    if not client:
        return get_local_response(body.query)
        
    try:
        system_prompt = get_system_prompt()
        
        messages = [{"role": "system", "content": system_prompt}]
        
        # Append conversation history
        for msg in body.history:
            role = "user" if msg.role == "user" else "assistant"
            messages.append({"role": role, "content": msg.content})
            
        # Append latest user query
        messages.append({"role": "user", "content": body.query})
        
        # The Groq client is synchronous: awaiting it directly would block
        # the event loop for the whole LLM round-trip and stall every other
        # request. Run it on a worker thread instead.
        completion = await asyncio.to_thread(
            client.chat.completions.create,
            model=GROQ_MODEL,
            messages=messages,
            response_format={"type": "json_object"},
            temperature=0.3,
            # The system prompt asks for 1-3 paragraph answers to detailed
            # technical questions; 200 tokens truncated those mid-sentence.
            max_tokens=1000
        )
        
        response_content = completion.choices[0].message.content
        data = json.loads(response_content)
        
        ai_text = data.get("ai_text", "I'm not quite sure how to answer that.")
        if not isinstance(ai_text, str) or not ai_text.strip():
            ai_text = "I'm not quite sure how to answer that."

        # Only pass through intents the frontend can render; anything
        # unexpected becomes a plain text response instead of breaking the UI.
        # Normalise case/whitespace first: a model reply of "Projects"
        # or " projects " used to fall through to "general" and lose
        # the projects carousel even though the intent was clear.
        intent = data.get("intent", "general")
        if isinstance(intent, str):
            intent = intent.strip().lower()
        if intent not in VALID_INTENTS:
            print(f"Unexpected intent from LLM: {intent!r}; falling back to 'general'.")
            intent = "general"
        
        # Post-process to restore missing apostrophes in common contractions
        ai_text = re.sub(r"\b[Ii]ve\b", "I've", ai_text)
        ai_text = re.sub(r"\b[Ii]m\b", "I'm", ai_text)
        ai_text = re.sub(r"\b[Dd]ont\b", "don't", ai_text)
        ai_text = re.sub(r"\b[Cc]ant\b", "can't", ai_text)
        ai_text = re.sub(r"\b[Yy]oure\b", "you're", ai_text)
        ai_text = re.sub(r"\b[Ww]eve\b", "we've", ai_text)
        ai_text = re.sub(r"\b[Tt]heyre\b", "they're", ai_text)

        # Bound the reply: max_tokens=1000 normally caps this, but a
        # model can still return a long tail; an unbounded ai_text would
        # stream in the frontend at 8ms/char for a very long time. Cap
        # at 4000 characters *including* the ellipsis: the frontend
        # sends this reply back as history on the next question, and
        # ChatMessageModel rejects content over 4000 characters — a
        # 4001-character truncated reply made every following question
        # in the session fail validation and fall back to the local
        # router.
        if len(ai_text) > 4000:
            ai_text = ai_text[:3999].rstrip() + "…"

        return ChatResponse(
            intent=intent,
            ai_text=ai_text
        )
        
    except Exception as e:
        print(f"AI backend fallback used: {e}")
        return get_local_response(body.query)

@app.get("/health")
async def health():
    # Machine-readable liveness for deploy platforms (Render, Railway,
    # uptime monitors): the root endpoint returns a greeting, not a
    # status. Only a boolean is exposed here, never the key itself.
    return {"status": "ok", "llm_configured": client is not None}


@app.get("/")
async def root():
    return {"message": "Hello from the AI Portfolio Backend!"}
