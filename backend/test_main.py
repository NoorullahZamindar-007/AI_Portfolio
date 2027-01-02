"""Regression tests for the offline keyword router in backend/main.py.

The router's own comments document repeated past misroutes; these tests
pin the fixed behaviour so a future edit cannot silently reintroduce
them. The router is pure (no API key needed), and the history validator
is exercised through the ChatRequest model.
"""

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main as backend_main
from main import ChatRequest, app, get_local_response


def test_health_endpoint_reports_status_and_llm_flag():
    with TestClient(app) as client:
        response = client.get("/health")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    # Only a boolean is exposed, never the key itself.
    assert isinstance(data["llm_configured"], bool)


def test_frontend_url_trailing_slashes_are_normalised_for_cors():
    # An Origin header never carries a trailing slash, so a
    # FRONTEND_URL copied from the browser address bar
    # ("https://example.com/") never matched and every CORS
    # preflight failed, silently dropping the chat to the offline
    # fallback. The parser strips trailing slashes, ignores blank
    # entries, and dedupes origins that normalise to the same value.
    parse = backend_main._parse_frontend_urls
    assert parse("https://example.com/") == ["https://example.com"]
    assert parse("https://example.com/, http://localhost:5173/") == [
        "https://example.com",
        "http://localhost:5173",
    ]
    assert parse("https://example.com, https://example.com/") == [
        "https://example.com"
    ]
    assert parse("") == []
    assert parse(" , ,") == []


def test_frontend_url_with_a_path_is_reduced_to_its_origin_for_cors():
    # An Origin header is only scheme + host + non-default port, so
    # a FRONTEND_URL copied from the address bar of a site served
    # under a path (e.g. a GitHub Pages project site) never matched
    # even after trailing slashes were stripped, and every CORS
    # preflight failed. Default ports are likewise omitted from
    # Origin headers, and hostnames arrive lowercased; a non-default
    # port and a bare "*" are kept as configured.
    parse = backend_main._parse_frontend_urls
    assert parse("https://user.github.io/Portfolio/") == [
        "https://user.github.io"
    ]
    assert parse("https://EXAMPLE.com:443/app?x=1") == ["https://example.com"]
    assert parse("http://localhost:5173/chat") == ["http://localhost:5173"]
    assert parse("https://example.com, https://example.com/app") == [
        "https://example.com"
    ]
    assert parse("*") == ["*"]


def test_frontend_url_with_an_invalid_port_is_dropped_not_widened():
    # An invalid port used to fall back to no port, silently widening
    # "https://example.com:99999" to the bare origin
    # "https://example.com" — a credentialed CORS origin the operator
    # never configured. Malformed entries are dropped, valid ones in
    # the same list still apply, and port 0 is never an Origin.
    parse = backend_main._parse_frontend_urls
    assert parse("https://example.com:99999") == []
    assert parse("https://example.com:abc") == []
    assert parse("https://example.com:0") == []
    assert parse("https://example.com:99999, http://localhost:5173") == [
        "http://localhost:5173"
    ]


def _intent(query: str) -> str:
    return get_local_response(query).intent


def test_machine_learning_routes_to_skills_not_education():
    # "machine learning" contains "learn", so a substring match used to
    # hit the education branch instead of skills.
    assert _intent("Tell me about machine learning") == "skills"


def test_pytorch_django_and_yolo_questions_route_to_skills():
    # PyTorch, Django and YOLO are on his LinkedIn headline but were
    # missing from the knowledge base and both routers, so "Do you know
    # PyTorch?" fell through to the generic reply that omits them.
    assert _intent("Do you know PyTorch?") == "skills"
    assert _intent("Have you used Django?") == "skills"
    assert _intent("What about YOLO object detection?") == "skills"
    reply = get_local_response("Do you know PyTorch?")
    assert "PyTorch" in reply.ai_text
    assert "Django" in reply.ai_text
    assert "YOLO" in reply.ai_text


def test_ai_topic_questions_route_to_skills():
    # "deep learning", "data science", "computer vision", "neural
    # networks" and "NLP" are core parts of his stack, but none was a
    # skills keyword, so those questions fell through to the generic
    # reply — and "Tell me about data science" hit the "about" branch
    # and showed the About Me card instead of the skills card.
    assert _intent("What is deep learning?") == "skills"
    assert _intent("Tell me about data science") == "skills"
    assert _intent("What is computer vision?") == "skills"
    assert _intent("Explain neural networks") == "skills"
    assert _intent("What is NLP?") == "skills"


def test_rest_of_stack_questions_route_to_skills():
    # SQL, TensorFlow, Keras, scikit-learn, Flask, Power BI, Tableau,
    # RAG, LLM, n8n, Zapier, OpenCV, pandas and numpy are all in the
    # knowledge base, but none was a skills keyword: "Do you know
    # SQL?" fell through to the generic reply that never mentioned the
    # tool asked about, and "experience with Power BI" hit the resume
    # branch on the word "experience" instead of skills.
    for query in (
        "Do you know SQL?",
        "Do you know TensorFlow?",
        "Have you used Keras?",
        "Do you know scikit-learn?",
        "Do you know Flask?",
        "Tell me about your experience with Power BI",
        "Have you used Tableau?",
        "What is RAG?",
        "What is an LLM?",
        "Do you use n8n?",
        "Do you use Zapier?",
        "Have you used OpenCV?",
        "Do you know pandas?",
        "Do you know numpy?",
    ):
        assert _intent(query) == "skills", query
    reply = get_local_response("Do you know SQL?")
    assert "SQL" in reply.ai_text
    assert "Flask" in reply.ai_text
    assert "n8n" in reply.ai_text


def test_hyphenated_tool_does_not_hit_education_branch():
    # "learn" is an education keyword, and regex \\b treats a hyphen as
    # a boundary, so "scikit-learn" used to match "learn" and answer
    # with his degrees instead of the skills card. A hyphenated tool
    # name is one token: "learn" must not match inside it — but a
    # standalone "learn" still routes to the education answer.
    assert _intent("Do you know scikit-learn?") == "skills"
    reply = get_local_response("Where did you learn data science?")
    assert reply.intent == "general"
    assert "Rana University" in reply.ai_text


def test_phrase_keywords_match_singular_and_plural_forms():
    # Single-word keywords allowed a trailing "s", but phrases
    # matched exactly: "traffic signs" and "phone numbers" missed
    # their singular phrase keywords, while "REST API" and "AI
    # agent" missed the plural phrase keywords ("rest apis", "ai
    # agents") — all fell through to the generic reply or the "me"
    # card. Both directions must route like the exact form.
    assert _intent("Tell me about traffic signs") == "projects"
    assert _intent("What are sign classifiers?") == "projects"
    assert _intent("What are your phone numbers?") == "contact"
    assert _intent("Do you know REST API?") == "skills"
    assert _intent("Do you know REST APIs?") == "skills"
    assert _intent("What is an AI agent?") == "skills"
    assert _intent("What is your service?") == "contact"
    # "noor news" is the exception: its final "s" is not a plural,
    # so "Noor new model" must not claim the Noor News Small facts,
    # while the model name itself still answers.
    reply = get_local_response("What is Noor new model?")
    assert "noor-news-small" not in reply.ai_text
    assert "noor-news-small-v1.0" in get_local_response(
        "What is Noor News Small?"
    ).ai_text


def test_bottom_does_not_route_to_projects():
    # "bottom" contains "bot", so a substring match used to hit the
    # projects branch.
    assert _intent("scroll to the bottom") == "general"


def test_cv_questions_route_to_resume():
    # "CV" is the word visitors actually use (the Portfolio site has a
    # Download CV button), but only "resume" was a keyword: "Can I see
    # your CV?" fell through to the generic reply. "OpenCV" must keep
    # routing to skills — "cv" inside it is part of one token.
    assert _intent("Can I see your CV?") == "resume"
    assert _intent("Can I download your CV?") == "resume"
    assert _intent("Send me your curriculum vitae") == "resume"
    assert _intent("Download your resume") == "resume"
    assert _intent("Have you used OpenCV?") == "skills"


def test_how_does_it_work_routes_to_general_not_resume():
    # Bare "work" used to sit in the resume keyword list, so "How does
    # it work?" (work as a verb) routed to the resume timeline.
    assert _intent("How does it work?") == "general"


def test_github_projects_routes_to_projects_not_contact():
    # Project queries contain contact keywords ("show my GitHub
    # projects" contains "github"), so projects are checked first.
    assert _intent("show my GitHub projects") == "projects"


def test_email_agent_project_routes_to_projects_not_contact():
    # "AI Email Auto-Responder Agent" contains "email", which used to
    # misroute to the contact card instead of projects.
    assert _intent("Tell me about the AI Email Auto-Responder Agent") == "projects"


def test_plain_email_routes_to_contact():
    assert _intent("What is your email?") == "contact"


def test_bare_greeting_gets_a_greeting_reply():
    assert _intent("Hello!") == "general"
    assert get_local_response("Hello!").ai_text.startswith("Hello!")
    assert get_local_response("Hi").ai_text.startswith("Hello!")


def test_ark_ai_routes_to_general_not_me():
    # "tell me about ARK AI" contains "about", so it used to hit the
    # "me" branch instead of answering about the company.
    assert _intent("Tell me about ARK AI") == "general"
    assert "February 2023" in get_local_response("Tell me about ARK AI").ai_text


def test_noor_nano_questions_route_to_general_not_me():
    # "tell me about Noor Nano" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the model program.
    assert _intent("What is Noor Nano?") == "general"
    reply = get_local_response("What is Noor Nano?")
    assert "Noor Nano" in reply.ai_text
    assert "TinyStories" in reply.ai_text
    assert _intent("Are you training your own model?") == "general"
    assert _intent("Tell me about your model program") == "general"


def test_noor_mini_questions_route_to_general_not_me():
    # "tell me about Noor Mini" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the second model. The reply must link the published Hugging Face
    # model and state the measured TinyStories results.
    assert _intent("What is Noor Mini?") == "general"
    reply = get_local_response("What is Noor Mini?")
    assert "Noor Mini" in reply.ai_text
    assert "TinyStories" in reply.ai_text
    assert "noor-mini-v1.0" in reply.ai_text
    assert _intent("Tell me about Noor Mini") == "general"


def test_bare_model_words_do_not_route_to_noor_models():
    # Bare "vision", "wiki" and "mini" are ordinary words: "What is
    # your vision for AI?" and "What is a wiki?" are general questions,
    # not questions about Noor Vision / Noor Wiki / Noor Mini, but the
    # bare keywords used to answer them with the model facts.
    assert _intent("What is your vision for AI?") == "general"
    assert get_local_response("What is your vision for AI?").ai_text.startswith(
        "I can help you explore"
    )
    assert _intent("What is your vision?") == "general"
    assert _intent("What is a wiki?") == "general"
    assert get_local_response("What is a wiki?").ai_text.startswith(
        "I can help you explore"
    )
    # A "mini project" is a project question, not a Noor Mini question.
    assert _intent("Tell me about a mini project") == "projects"
    # The named models must still answer.
    assert "Noor Vision" in get_local_response("What is Noor Vision?").ai_text
    assert "Noor Wiki" in get_local_response("What is Noor Wiki?").ai_text
    assert "Noor Mini" in get_local_response("What is Noor Mini?").ai_text
    assert "Noor Vision" in get_local_response("Tell me about the vision model").ai_text


def test_bare_nano_and_ark_do_not_route_to_noor_or_ark_ai():
    # Same bug class as bare "vision"/"wiki"/"mini" above, missed in
    # that fix: bare "nano" and "ark" are ordinary words, so "What does
    # nano mean?" answered with the Noor Nano facts and "What is Noah's
    # Ark?" answered with the ARK AI facts. Only the model/company
    # names route to those replies now.
    assert _intent("What does nano mean?") == "general"
    assert get_local_response("What does nano mean?").ai_text.startswith(
        "I can help you explore"
    )
    assert _intent("What is Noah's Ark?") == "general"
    assert get_local_response("What is Noah's Ark?").ai_text.startswith(
        "I can help you explore"
    )
    assert _intent("What is an ark?") == "general"
    # The named model and company must still answer.
    assert "Noor Nano" in get_local_response("What is Noor Nano?").ai_text
    assert "Noor Nano" in get_local_response("Tell me about Noor Nano").ai_text
    assert "ARK AI" in get_local_response("What is ARK AI?").ai_text
    assert "ARK AI" in get_local_response("Tell me about ARK AI").ai_text


def test_noor_vision_questions_route_to_general_not_me():
    # "tell me about Noor Vision" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the fourth model. The reply must link the published Hugging Face
    # model and state the measured CIFAR-10 result — and a plain
    # "computer vision" question must still route to skills, not here.
    assert _intent("What is Noor Vision?") == "general"
    reply = get_local_response("What is Noor Vision?")
    assert "Noor Vision" in reply.ai_text
    assert "CIFAR-10" in reply.ai_text
    assert "noor-vision-v1.0" in reply.ai_text
    # Test accuracy was added to the knowledge base, carousel and
    # frontend fallback on 2 December but missed here; the offline
    # reply must state both measured accuracies.
    assert "0.7534" in reply.ai_text
    assert "0.7542" in reply.ai_text
    assert _intent("Tell me about Noor Vision") == "general"
    assert _intent("What is computer vision?") == "skills"


def test_noor_wiki_questions_route_to_general_not_me():
    # "tell me about Noor Wiki" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the third model. The reply must link the published Hugging Face
    # model and state the measured WikiText-2 results.
    assert _intent("What is Noor Wiki?") == "general"
    reply = get_local_response("What is Noor Wiki?")
    assert "Noor Wiki" in reply.ai_text
    assert "WikiText-2" in reply.ai_text
    assert "noor-wiki-v1.0" in reply.ai_text
    assert _intent("Tell me about Noor Wiki") == "general"


def test_knowledge_base_mentions_noor_mini():
    # The LLM path answers from the knowledge base, so the Mini facts
    # must be in the rendered system prompt, not just the router.
    prompt = backend_main.get_system_prompt()
    assert "Noor Mini" in prompt
    assert "1.8754" in prompt
    assert "published on Hugging Face on 25 November 2026" in prompt


def test_knowledge_base_mentions_noor_vision():
    # The LLM path answers from the knowledge base, so the Vision facts
    # must be in the rendered system prompt, not just the router.
    prompt = backend_main.get_system_prompt()
    assert "Noor Vision" in prompt
    assert "4,771,082" in prompt
    assert "0.7534" in prompt


def test_noor_medium_questions_route_to_general_not_me():
    # "tell me about Noor Medium" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the fifth model. The reply must link the published Hugging Face
    # model and state the measured TinyStories results — and a plain
    # "what is a medium?" question must stay generic, not route here.
    assert _intent("What is Noor Medium?") == "general"
    reply = get_local_response("What is Noor Medium?")
    assert "Noor Medium" in reply.ai_text
    assert "TinyStories" in reply.ai_text
    assert "noor-medium-v1.0" in reply.ai_text
    assert "1.8202" in reply.ai_text
    assert "1.8115" in reply.ai_text
    assert _intent("Tell me about Noor Medium") == "general"
    assert _intent("What is a medium?") == "general"
    assert get_local_response("What is a medium?").ai_text.startswith(
        "I can help you explore"
    )


def test_noor_psd_questions_route_to_general_not_me():
    # "tell me about Noor PSD" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the sixth model. The reply must say it is still in progress and
    # not published — and must NOT state evaluation results or a
    # Hugging Face link, because none are published yet.
    assert _intent("What is Noor PSD?") == "general"
    reply = get_local_response("What is Noor PSD?")
    assert "Noor PSD" in reply.ai_text
    assert "in progress" in reply.ai_text
    assert "not been published" in reply.ai_text
    assert "huggingface.co" not in reply.ai_text
    assert _intent("Tell me about Noor PSD") == "general"


def test_noor_math_tiny_questions_route_to_general_not_me():
    # "tell me about Noor Math Tiny" contains "about", so without a
    # dedicated branch it hit the "me" card instead of answering about
    # the model. The reply must link the published Hugging Face model
    # and state the measured test exact-match — and a plain "what is
    # math?" question must stay generic, not route here.
    assert _intent("What is Noor Math Tiny?") == "general"
    reply = get_local_response("What is Noor Math Tiny?")
    assert "Noor Math Tiny" in reply.ai_text
    assert "noor-math-tiny-v1.0" in reply.ai_text
    assert "0.88975" in reply.ai_text
    assert "0.646" in reply.ai_text
    assert _intent("Tell me about Noor Math Tiny") == "general"
    assert _intent("What is math?") == "general"
    assert get_local_response("What is math?").ai_text.startswith(
        "I can help you explore"
    )


def test_knowledge_base_mentions_noor_math_tiny():
    # The LLM path answers from the knowledge base, so the Math Tiny
    # facts must be in the rendered system prompt, not just the router.
    prompt = backend_main.get_system_prompt()
    assert "Noor Math Tiny" in prompt
    assert "0.88975" in prompt
    assert "published on Hugging Face on 11 December 2026" in prompt


def test_december_models_route_to_general_not_me():
    # Noor Fashion Vision and Noor Digit Vision (published 19 Dec
    # 2026) and Noor Code Tiny (20 Dec 2026) had no router branch:
    # "tell me about ..." hit the "me" card on "about" and a plain
    # "what is ...?" fell through to the generic reply. Bare
    # "fashion"/"digit"/"code" are ordinary words and must stay
    # generic.
    for query, slug, metric in [
        ("What is Noor Fashion Vision?", "noor-fashion-vision-v1.0", "0.9469"),
        ("Tell me about Noor Digit Vision", "noor-digit-vision-v1.0", "0.9963"),
        ("What is Noor Code Tiny?", "noor-code-tiny-v1.0", "2.0798"),
    ]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert slug in reply.ai_text
        assert metric in reply.ai_text
    for query in ["What is fashion?", "What is a digit?", "What is code?"]:
        assert get_local_response(query).ai_text.startswith(
            "I can help you explore"
        )


def test_knowledge_base_mentions_december_models():
    # The LLM path answers from the knowledge base, so the three
    # December models' facts must be in the rendered system prompt.
    prompt = backend_main.get_system_prompt()
    for name, metric in [
        ("Noor Fashion Vision", "0.9469"),
        ("Noor Digit Vision", "0.9963"),
        ("Noor Code Tiny", "2.0798"),
    ]:
        assert name in prompt
        assert metric in prompt


def test_noor_emotion_tiny_routes_to_general_not_projects():
    # Noor Emotion Tiny v1.0 (published 21 Dec 2026) had no router
    # branch, and bare "emotion" in the projects branch (there for
    # the Facial Emotion Recognition System) claimed its name, so
    # both phrasings showed the projects carousel. Bare "emotion"
    # and the facial-recognition project must stay on projects.
    for query in ["What is Noor Emotion Tiny?", "Tell me about Noor Emotion Tiny"]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-emotion-tiny-v1.0" in reply.ai_text
        assert "0.6512" in reply.ai_text
        assert "0.5972" in reply.ai_text
    assert _intent("What is the Facial Emotion Recognition System?") == "projects"
    assert _intent("Tell me about emotion recognition") == "projects"


def test_latest_model_question_names_noor_code_review_medium():
    # "What is your latest model?" fell through to the generic
    # reply: "your model" (singular, in the Noor Nano branch) does
    # not match across "latest". As of 1 Jan 2027 the most recent
    # publication is Noor Code Review Medium v1.0 (31 Dec). "Latest
    # project" must stay on the projects carousel.
    for query in [
        "What is your latest model?",
        "Tell me about your newest model",
        "What is his most recent model?",
    ]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-code-review-medium-v1.0" in reply.ai_text
        assert "38,067,204" in reply.ai_text
        assert "0.6554" in reply.ai_text
    assert _intent("What is your latest project?") == "projects"


def test_noor_code_review_tiny_routes_to_its_own_facts_not_code_tiny():
    # Noor Code Review Tiny v1.0 (published 28 Dec 2026) had no
    # router branch, and the "noor code" branch claimed its name,
    # so asking about it answered with Noor Code Tiny's facts (a
    # different model, 14,469,120 parameters). Bare "code review"
    # is a general question and must not claim the model.
    for query in ["What is Noor Code Review Tiny?", "Tell me about Noor Code Review Tiny v1.0"]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-code-review-tiny-v1.0" in reply.ai_text
        assert "2,598,150" in reply.ai_text
        assert "14,469,120" not in reply.ai_text
    reply = get_local_response("Do you do code review?")
    assert "noor-code-review-tiny" not in reply.ai_text
    # Noor Code Tiny itself still routes to its own facts.
    assert "noor-code-tiny-v1.0" in get_local_response("What is Noor Code Tiny?").ai_text


def test_knowledge_base_mentions_noor_code_review_tiny():
    # The LLM path answers from the knowledge base, so Noor Code
    # Review Tiny's facts (with the synthetic-data caveat) must be
    # in the rendered system prompt.
    prompt = backend_main.get_system_prompt()
    assert "Noor Code Review Tiny" in prompt
    assert "2,598,150" in prompt
    assert "synthetic data only" in prompt
    assert "Published on Hugging Face on 28 December 2026" in prompt


def test_groq_api_key_is_stripped_and_blank_means_unconfigured(monkeypatch):
    # A key pasted into the host's env settings with a trailing
    # space/newline is truthy, so a client was built and /health
    # reported llm_configured=true while every Groq call failed
    # auth and silently fell back to the local router.
    monkeypatch.setenv("GROQ_API_KEY", "  test-key\n")
    assert backend_main._groq_api_key() == "test-key"
    monkeypatch.setenv("GROQ_API_KEY", "   ")
    assert backend_main._groq_api_key() is None
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert backend_main._groq_api_key() is None


def test_noor_news_small_routes_to_general_not_me_or_generic():
    # Noor News Small v1.0 (published 24 Dec 2026) had no router
    # branch: "What is Noor News Small?" fell through to the generic
    # reply and "Tell me about Noor News Small" hit the "me" branch
    # on "about". Bare "news" must stay a general question.
    for query in ["What is Noor News Small?", "Tell me about Noor News Small v1.0"]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-news-small-v1.0" in reply.ai_text
        assert "0.6255" in reply.ai_text
        assert "0.5200" in reply.ai_text
    reply = get_local_response("What is the news today?")
    assert "noor-news-small" not in reply.ai_text


def test_noor_sentiment_small_routes_to_general_not_me_or_generic():
    # Noor Sentiment Small v1.0 (published 26 Dec 2026) had no
    # router branch: "What is Noor Sentiment Small?" fell through
    # to the generic reply and "Tell me about Noor Sentiment Small"
    # hit the "me" branch on "about". Bare "sentiment" must stay a
    # general question.
    for query in ["What is Noor Sentiment Small?", "Tell me about Noor Sentiment Small v1.0"]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-sentiment-small-v1.0" in reply.ai_text
        assert "37,446,658" in reply.ai_text
        assert "0.913" in reply.ai_text
    reply = get_local_response("What is sentiment analysis?")
    assert "noor-sentiment-small" not in reply.ai_text


def test_knowledge_base_mentions_noor_sentiment_small():
    # The LLM path answers from the knowledge base, so Noor
    # Sentiment Small's facts must be in the rendered system prompt.
    prompt = backend_main.get_system_prompt()
    assert "Noor Sentiment Small" in prompt
    assert "0.913" in prompt
    assert "Published on Hugging Face on 26 December 2026" in prompt


def test_knowledge_base_mentions_noor_news_small():
    # The LLM path answers from the knowledge base, so Noor News
    # Small's facts must be in the rendered system prompt.
    prompt = backend_main.get_system_prompt()
    assert "Noor News Small" in prompt
    assert "0.6255" in prompt
    assert "Published on Hugging Face on 24 December 2026" in prompt


def test_knowledge_base_mentions_noor_emotion_tiny():
    # The LLM path answers from the knowledge base, so Noor Emotion
    # Tiny's facts must be in the rendered system prompt.
    prompt = backend_main.get_system_prompt()
    assert "Noor Emotion Tiny" in prompt
    assert "0.6512" in prompt
    assert "Published on Hugging Face on 21 December 2026" in prompt


def test_bare_psd_does_not_route_to_noor_psd():
    # Bare "psd" is also a Photoshop file format: "What is a PSD
    # file?" is a general question, not one about Noor PSD — only the
    # model name routes to the in-progress reply.
    assert _intent("What is a PSD file?") == "general"
    assert get_local_response("What is a PSD file?").ai_text.startswith(
        "I can help you explore"
    )
    assert _intent("How do I open a PSD in Photoshop?") == "general"
    # The named model must still answer.
    assert "Noor PSD" in get_local_response("What is Noor PSD?").ai_text


def test_knowledge_base_mentions_noor_psd():
    # The LLM path answers from the knowledge base, so the PSD facts
    # must be in the rendered system prompt, not just the router. The
    # entry states the model is in progress and unpublished, and the
    # system prompt tells the LLM not to invent results or a link.
    prompt = backend_main.get_system_prompt()
    assert "Noor PSD" in prompt
    assert "has not been published" in prompt
    assert "do not state evaluation results" in prompt


def test_knowledge_base_mentions_noor_wiki():
    # The LLM path answers from the knowledge base, so the Wiki facts
    # must be in the rendered system prompt, not just the router.
    prompt = backend_main.get_system_prompt()
    assert "Noor Wiki" in prompt
    assert "25,178,880" in prompt


def test_knowledge_base_mentions_noor_medium():
    # The LLM path answers from the knowledge base, so the Medium facts
    # must be in the rendered system prompt, not just the router.
    prompt = backend_main.get_system_prompt()
    assert "Noor Medium" in prompt
    assert "50,353,152" in prompt
    assert "1.8202" in prompt
    assert "1.8115" in prompt


def test_language_model_question_stays_generic():
    # No "language model" keyword on purpose: "What is a language
    # model?" is a general question, not a question about Noor Nano.
    assert _intent("What is a language model?") == "general"
    assert get_local_response("What is a language model?").ai_text.startswith("I can help you explore")


def test_knowledge_base_mentions_noor_nano():
    # The LLM path answers from the knowledge base, so the program
    # facts must be in the rendered system prompt, not just the router.
    prompt = backend_main.get_system_prompt()
    assert "Noor Nano" in prompt
    assert "10,492,416" in prompt


def test_what_is_your_name_routes_to_me_not_generic():
    # "What is your name?" is an about-me question, but it used to fall
    # through to the generic reply. "your name" as a phrase must not
    # steal project or company questions, which are caught earlier.
    assert _intent("What is your name?") == "me"
    assert _intent("What is the name of the Facial Emotion Recognition System?") == "projects"
    assert _intent("What is the name of your company?") == "general"


def test_traffic_sign_question_routes_to_projects_not_me():
    # "Tell me about the traffic sign classifier" contains "about",
    # so it used to hit the "me" branch instead of projects.
    assert _intent("Tell me about the traffic sign classifier") == "projects"
    assert _intent("What is the traffic sign demo?") == "projects"
    assert _intent("Tell me about the traffic sign classification model") == "projects"


def test_social_media_project_title_routes_to_projects_not_me():
    # The carousel project "AI Social Media Auto-Post Generator"
    # contains "about" in "Tell me about ...", so its exact title
    # used to hit the "me" branch instead of projects.
    assert _intent("Tell me about the AI Social Media Auto-Post Generator") == "projects"
    assert _intent("What is the social media generator?") == "projects"
    assert _intent("What is social media?") == "general"


def test_founder_question_answers_about_ark_ai():
    assert _intent("Who founded ARK AI?") == "general"
    assert "ARK AI" in get_local_response("Who founded ARK AI?").ai_text
    assert _intent("What is your startup?") == "general"


def test_hi_does_not_match_his():
    # The greeting matcher must not steal "his": "what is his work
    # experience" still routes to the resume timeline.
    assert _intent("What is his work experience?") == "resume"


def test_greeting_with_intent_still_routes_to_the_intent():
    assert _intent("Hi, show me your projects") == "projects"


def test_education_and_experience_phrases_still_route():
    assert _intent("Where did you study?") == "general"
    assert _intent("Tell me about your work experience") == "resume"
    assert _intent("What are your skills in Python?") == "skills"


def test_history_validator_keeps_only_recent_messages():
    # 40 short messages: only the most recent 30 survive.
    history = [
        {"role": "user", "content": f"message {i}"} for i in range(40)
    ]
    request = ChatRequest(query="hello", history=history)

    assert len(request.history) == 30
    assert request.history[0].content == "message 10"
    assert request.history[-1].content == "message 39"


def test_history_validator_respects_character_budget():
    # 30 messages of 1000 chars each far exceed the 12000-char budget:
    # only the newest messages within budget are kept.
    history = [
        {"role": "user", "content": "x" * 1000} for _ in range(30)
    ]
    request = ChatRequest(query="hello", history=history)

    total = sum(len(msg.content) for msg in request.history)
    assert total <= ChatRequest.MAX_HISTORY_CHARS
    assert len(request.history) == 12


def test_history_validator_always_keeps_the_newest_message():
    # Even a single message over the budget must survive, so a long
    # question is never dropped. (A >12000-char message cannot arrive
    # through the public model — content caps at 4000 — so call the
    # validator directly with an unvalidated message.)
    from main import ChatMessageModel

    long_msg = ChatMessageModel.model_construct(role="user", content="y" * 20000)
    kept = ChatRequest.keep_recent_history([long_msg])

    assert kept == [long_msg]


def test_history_over_50_messages_validates_and_trims():
    # A long session sends more than 50 messages; the old max_length=50
    # rejected those with 422, so every question past 25 exchanges lost
    # its LLM answer and silently fell back to the local router.
    history = [
        {"role": "user", "content": f"message {i}"} for i in range(60)
    ]
    request = ChatRequest(query="hello", history=history)

    assert len(request.history) == 30
    assert request.history[0].content == "message 30"
    assert request.history[-1].content == "message 59"


def test_blank_query_and_blank_message_are_rejected():
    with pytest.raises(Exception):
        ChatRequest(query="   ", history=[])
    with pytest.raises(Exception):
        ChatRequest(query="hello", history=[{"role": "user", "content": "  "}])


def _reset_rate_limit():
    # The limiter is per-IP in memory and TestClient always connects
    # from the same address, so a test that exhausts the budget would
    # 429 every later chat test in this process. Reset between tests
    # (slowapi keeps the store on the private _storage attribute).
    backend_main.limiter._storage.reset()


def test_chat_endpoint_answers_offline_without_a_key(monkeypatch):
    # No GROQ_API_KEY in the test environment, but force the offline
    # path explicitly so this test never calls the LLM even if a key
    # is ever set where tests run.
    monkeypatch.setattr(backend_main, "client", None)
    _reset_rate_limit()
    with TestClient(app) as client:
        response = client.post("/api/chat", json={"query": "hello"})

    assert response.status_code == 200
    assert response.json()["intent"] == "general"


def test_chat_endpoint_accepts_long_history(monkeypatch):
    # 26 exchanges = 52 history messages: the old max_length=50 answered
    # this with 422, and the frontend silently fell back to local replies
    # for the rest of the session.
    monkeypatch.setattr(backend_main, "client", None)
    _reset_rate_limit()
    history = [{"role": "user", "content": f"message {i}"} for i in range(52)]
    with TestClient(app) as client:
        response = client.post("/api/chat", json={"query": "hello", "history": history})

    assert response.status_code == 200
    assert response.json()["intent"] == "general"


def test_chat_endpoint_rejects_overlong_query(monkeypatch):
    # The frontend caps its inputs at this limit, so the contract must
    # hold: a query over 2000 chars is a 422, not a 200 answered
    # silently by the local router. A query at exactly the limit still
    # answers.
    monkeypatch.setattr(backend_main, "client", None)
    _reset_rate_limit()
    with TestClient(app) as client:
        overlong = client.post("/api/chat", json={"query": "x" * 2001})
        at_limit = client.post("/api/chat", json={"query": "x" * 2000})

    assert overlong.status_code == 422
    assert at_limit.status_code == 200


def test_chat_endpoint_rate_limits_after_30_requests_per_minute(monkeypatch):
    # The endpoint costs Groq quota, so an open URL must not be
    # hammerable: 30 requests in a minute pass, the 31st is rejected.
    monkeypatch.setattr(backend_main, "client", None)
    _reset_rate_limit()
    with TestClient(app) as client:
        statuses = [
            client.post("/api/chat", json={"query": "hello"}).status_code
            for _ in range(31)
        ]

    assert statuses[:30] == [200] * 30
    assert statuses[30] == 429

    # A 429 must say when to retry (RFC 7231 §7.1.3); the window is one
    # minute, so the header says 60 seconds.
    with TestClient(app) as client:
        response = client.post("/api/chat", json={"query": "hello"})
    assert response.status_code == 429
    assert response.headers["retry-after"] == "60"


def test_rate_limit_is_per_visitor_behind_cloudflare(monkeypatch):
    # The backend runs on Render behind Cloudflare, so every request
    # arrives from a Render proxy address: keying the limiter on the
    # socket address put ALL visitors in one 30/minute bucket, and one
    # visitor's burst 429d everyone else. The limiter must key on
    # CF-Connecting-IP instead, so each visitor gets their own budget.
    monkeypatch.setattr(backend_main, "client", None)
    _reset_rate_limit()
    with TestClient(app) as client:
        statuses = [
            client.post(
                "/api/chat",
                json={"query": "hello"},
                headers={"CF-Connecting-IP": "203.0.113.1"},
            ).status_code
            for _ in range(31)
        ]
        other_visitor = client.post(
            "/api/chat",
            json={"query": "hello"},
            headers={"CF-Connecting-IP": "203.0.113.2"},
        ).status_code

    assert statuses[:30] == [200] * 30
    assert statuses[30] == 429
    assert other_visitor == 200


def test_blank_cf_connecting_ip_falls_back_to_socket_address():
    # A whitespace-only CF-Connecting-IP header is truthy, so checking
    # it before stripping returned "" and keyed every such visitor
    # into one shared empty-string rate-limit bucket. It must fall
    # back to the socket address, like a missing header does; a real
    # padded address still strips to itself.
    from starlette.requests import Request

    def request_with(header_value):
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/chat",
                "headers": [(b"cf-connecting-ip", header_value)],
                "client": ("198.51.100.7", 1234),
            }
        )

    assert backend_main._client_ip(request_with(b"   ")) == "198.51.100.7"
    assert backend_main._client_ip(request_with(b" 203.0.113.9 ")) == "203.0.113.9"


def test_spoofed_x_forwarded_for_does_not_create_a_new_budget(monkeypatch):
    # Render appends to whatever X-Forwarded-For the client sent, so
    # its leftmost entry is client-forgeable: rotating it must not mint
    # a fresh budget. The same CF-Connecting-IP with a different forged
    # X-Forwarded-For still shares one bucket.
    monkeypatch.setattr(backend_main, "client", None)
    _reset_rate_limit()
    with TestClient(app) as client:
        for i in range(30):
            response = client.post(
                "/api/chat",
                json={"query": "hello"},
                headers={
                    "CF-Connecting-IP": "203.0.113.1",
                    "X-Forwarded-For": f"198.51.100.{i}",
                },
            )
            assert response.status_code == 200
        forged = client.post(
            "/api/chat",
            json={"query": "hello"},
            headers={
                "CF-Connecting-IP": "203.0.113.1",
                "X-Forwarded-For": "198.51.100.99",
            },
        )

    assert forged.status_code == 429


def test_configured_groq_model_is_not_the_retired_llama_id():
    # Groq shut llama-3.3-70b-versatile down for free/developer-tier use
    # on 16 Aug 2026; calling it returns model_not_found and every chat
    # silently falls back to the local router. Pin the configured model
    # to Groq's named replacement so a future edit cannot reintroduce it.
    assert backend_main.GROQ_MODEL == "openai/gpt-oss-120b"


def test_chat_endpoint_calls_the_configured_groq_model(monkeypatch):
    # The LLM call must use the configured model id, not a stale literal
    # buried in the call site.
    captured = {}

    class FakeMessage:
        content = '{"intent": "general", "ai_text": "hi there"}'

    class FakeChoice:
        message = FakeMessage()

    class FakeCompletion:
        choices = [FakeChoice()]

    class FakeCompletions:
        def create(self, **kwargs):
            captured.update(kwargs)
            return FakeCompletion()

    class FakeChat:
        completions = FakeCompletions()

    class FakeClient:
        chat = FakeChat()

    monkeypatch.setattr(backend_main, "client", FakeClient())
    _reset_rate_limit()
    with TestClient(app) as client:
        response = client.post("/api/chat", json={"query": "hello"})

    assert response.status_code == 200
    assert captured.get("model") == backend_main.GROQ_MODEL == "openai/gpt-oss-120b"
    assert captured.get("response_format") == {"type": "json_object"}


def _client_with_llm_content(monkeypatch, content, choices=None):
    """Install a fake Groq client returning *content* as the LLM reply.

    choices defaults to a single choice carrying the content; pass []
    to simulate an empty choices list.
    """

    class FakeMessage:
        pass

    class FakeChoice:
        message = FakeMessage()

    FakeChoice.message.content = content

    class FakeCompletion:
        pass

    FakeCompletion.choices = [FakeChoice()] if choices is None else choices

    class FakeCompletions:
        def create(self, **kwargs):
            return FakeCompletion()

    class FakeChat:
        completions = FakeCompletions()

    class FakeClient:
        chat = FakeChat()

    monkeypatch.setattr(backend_main, "client", FakeClient())


def _post_chat(query):
    _reset_rate_limit()
    with TestClient(app) as client:
        return client.post("/api/chat", json={"query": query})


def test_malformed_llm_json_falls_back_to_local_router(monkeypatch):
    # A model reply that is not JSON used to be handled by the generic
    # fallback, but nothing pinned that: the endpoint must still answer
    # 200 with the local router's reply, not a 500.
    _client_with_llm_content(monkeypatch, '{"not json')

    response = _post_chat("hello")

    assert response.status_code == 200
    assert response.json()["intent"] == "general"


def test_empty_llm_choices_fall_back_to_local_router(monkeypatch):
    # choices[0] on an empty list raises IndexError inside the LLM
    # branch; the endpoint must recover with the local router.
    _client_with_llm_content(monkeypatch, "unused", choices=[])

    response = _post_chat("hello")

    assert response.status_code == 200
    assert response.json()["intent"] == "general"


def test_llm_intent_is_normalised_and_unknown_intents_fall_back(monkeypatch):
    # "Projects" (capitalised) must reach the projects intent, while an
    # unknown intent and an empty ai_text fall back to the general
    # intent with the default "not quite sure" text.
    _client_with_llm_content(
        monkeypatch, '{"intent": "Projects", "ai_text": "hi"}'
    )

    response = _post_chat("show me your projects")

    assert response.status_code == 200
    assert response.json()["intent"] == "projects"
    assert response.json()["ai_text"] == "hi"

    _client_with_llm_content(
        monkeypatch, '{"intent": "bogus", "ai_text": ""}'
    )

    response = _post_chat("hello")

    assert response.status_code == 200
    assert response.json()["intent"] == "general"
    assert response.json()["ai_text"] == "I'm not quite sure how to answer that."

def test_truncated_llm_reply_still_validates_as_history(monkeypatch):
    # A truncated reply used to be 4000 chars + the ellipsis = 4001,
    # one over ChatMessageModel's content limit: the frontend sends
    # the reply back as history, so every later question in the
    # session failed validation (422) and silently fell back to the
    # local router. The capped reply must round-trip as history.
    import json as _json

    long_text = "word " * 1200  # 6000 chars
    _client_with_llm_content(
        monkeypatch, _json.dumps({"intent": "general", "ai_text": long_text})
    )
    response = _post_chat("hello")
    assert response.status_code == 200
    ai_text = response.json()["ai_text"]
    assert len(ai_text) <= 4000
    assert ai_text.endswith("…")
    # Must validate as a history message on the next request.
    ChatRequest(
        query="follow-up",
        history=[{"role": "assistant", "content": ai_text}],
    )


def test_every_skill_chip_routes_to_skills():
    # Every skill chip in frontend/src/data/skills.ts sends "Tell me
    # about your experience with X.", but 25 of the 43 skills were not
    # router keywords: the word "experience" sent them to the resume
    # branch (and GitHub to contact), contradicting the UI that
    # generated the query. Keep this list in sync with skills.ts.
    skills = [
        "Python", "Pandas", "NumPy", "SciPy", "Matplotlib", "Scikit-learn",
        "TensorFlow", "Keras", "PyTorch", "YOLO", "Classification",
        "Regression", "Clustering", "Forecasting", "AI Agents",
        "RAG Concepts", "LLM APIs", "Zapier", "Make", "n8n", "Webhooks",
        "JSON Automation", "Flask", "Django", "REST APIs", "HTML", "CSS",
        "Bootstrap", "Tailwind CSS", "MySQL", "SQL Server", "SQLite",
        "Power BI", "Tableau", "Dashboards", "Reporting", "Git", "GitHub",
        "VS Code", "Anaconda", "Google Colab", "Documentation", "Teaching",
    ]
    for skill in skills:
        query = f"Tell me about your experience with {skill}."
        assert _intent(query) == "skills", query


def test_natural_contact_phrasings_route_to_contact():
    # None of these carried a contact keyword, so they fell through to
    # the generic reply instead of showing the contact card.
    for query in [
        "What's your phone number?",
        "What's your WhatsApp number?",
        "How can I get in touch?",
        "How do I reach you?",
        "How can I reach him?",
    ]:
        assert _intent(query) == "contact", query
    # The WhatsApp support-bot project must still route to projects:
    # only the "whatsapp number" phrase is a contact keyword.
    assert _intent("Tell me about your WhatsApp bot") == "projects"


def test_location_questions_answer_kabul():
    # Location questions matched no branch and got the generic reply,
    # even though the knowledge base states Kabul, Afghanistan.
    for query in [
        "Where are you based?",
        "Where do you live?",
        "Where are you from?",
        "What is your location?",
    ]:
        response = get_local_response(query)
        assert response.intent == "general", query
        assert "Kabul, Afghanistan" in response.ai_text, query


def test_hiring_and_availability_questions_route_to_contact():
    # Hiring/availability phrasings carried no contact keyword, so
    # they fell through to the generic reply ("How can I hire
    # Noorullah?" even hit the "me" branch on his name) instead of
    # showing the contact card.
    for query in [
        "Can I hire you?",
        "How can I hire Noorullah?",
        "Are you available for work?",
        "Are you available for freelance work?",
        "Are you open to work?",
        "Can I work with you?",
    ]:
        assert _intent(query) == "contact", query
    # Phrase-scoped only: general questions and experience questions
    # must not be stolen by bare "hire"/"available"/"freelance".
    assert _intent("What is hiring?") == "general"
    assert _intent("Tell me about your freelance experience.") == "resume"


def test_work_history_phrasings_route_to_resume():
    # Work-history phrasings carried no resume keyword (bare "work"
    # was deliberately removed so "How does it work?" stays general),
    # so they fell through to the generic reply instead of showing
    # the experience timeline.
    for query in [
        "Where have you worked?",
        "Where did you work before?",
        "Who have you worked for?",
        "Where do you work now?",
        "What is your work background?",
        "Show me your employment history",
    ]:
        assert _intent(query) == "resume", query
    # Phrase-scoped only: verb-"work" and hiring questions must not
    # be stolen by the new phrases.
    assert _intent("How does it work?") == "general"
    assert _intent("Can I work with you?") == "contact"


def test_models_and_hugging_face_questions_answer_with_profile():
    # Only individual model names routed anywhere, so questions about
    # his models as a whole or his Hugging Face profile fell through
    # to the generic reply that never mentioned the published models.
    for query in [
        "Show me your models",
        "What models have you built?",
        "Which models did you train?",
        "What is your Hugging Face profile?",
        "Are your models on Hugging Face?",
    ]:
        response = get_local_response(query)
        assert response.intent == "general", query
        assert "https://huggingface.co/Noor-Khan" in response.ai_text, query
    # Specific-model questions still get that model's facts, and the
    # general "What is Hugging Face?" question is not stolen.
    assert "Noor Nano v1.0" in get_local_response(
        "Tell me about Noor Nano on Hugging Face"
    ).ai_text
    assert "I can help you explore" in get_local_response(
        "What is Hugging Face?"
    ).ai_text


def test_knowledge_ai_questions_answer_about_the_product():
    # The ARK AI reply names Knowledge AI, but asking about it
    # directly fell through to the generic reply, or the "me" card
    # via "about" in "Tell me about Knowledge AI".
    for query in ["What is Knowledge AI?", "Tell me about Knowledge AI"]:
        response = get_local_response(query)
        assert response.intent == "general", query
        assert "document Q&A" in response.ai_text, query
    # Phrase-scoped only: bare "knowledge" is a general question.
    assert "I can help you explore" in get_local_response(
        "What is knowledge?"
    ).ai_text


def test_qualifications_questions_answer_with_education():
    # "What are your qualifications?" and "What is your educational
    # background?" carried no education keyword ("education" does not
    # match inside "educational"), so they got the generic reply.
    for query in [
        "What are your qualifications?",
        "What is your educational background?",
        "Tell me about your academic background",
    ]:
        response = get_local_response(query)
        assert response.intent == "general", query
        assert "Rana University" in response.ai_text, query


def test_role_and_background_questions_route_to_me():
    # About-me phrasings with no "about"/name keyword fell through
    # to the generic reply instead of showing the profile card.
    for query in [
        "What do you do for a living?",
        "What is your current role?",
        "What is your profession?",
        "What is your background?",
    ]:
        assert _intent(query) == "me", query
    # Earlier branches keep their more specific background answers.
    assert _intent("What is your work background?") == "resume"
    assert "Rana University" in get_local_response(
        "What is your educational background?"
    ).ai_text


def test_employer_name_questions_route_to_resume():
    # Questions naming a past employer carried no resume keyword:
    # "Tell me about Islamic Relief" hit the "me" branch on "about",
    # "What did you do at AMHTC?" fell through to the generic reply,
    # and "What did you do at Ghazi Amanullah Khan University?" hit
    # the education branch on "university" and answered with his
    # degrees instead of his lecturer role there.
    for query in [
        "Tell me about Islamic Relief",
        "What did you do at Islamic Relief Afghanistan?",
        "What did you do at AMHTC?",
        "What did you do at Ghazi Amanullah Khan University?",
        "Tell me about your time at IO Global",
    ]:
        assert _intent(query) == "resume", query
    # Plain education questions must keep the education answer.
    assert "Rana University" in get_local_response(
        "Which university did you attend?"
    ).ai_text


def test_pricing_services_and_start_date_questions_route_to_contact():
    # Pricing, services and start-date phrasings carried no contact
    # keyword, so they fell through to the generic reply instead of
    # showing the contact card. The reply states no price and no
    # availability claim.
    for query in [
        "How much do you charge?",
        "What are your rates?",
        "What services do you offer?",
        "Tell me about your services",
        "What is your availability?",
        "When can you start?",
        "Are you open to remote work?",
        "Do you work remotely?",
    ]:
        assert _intent(query) == "contact", query
    # Phrase-scoped only: experience questions must not be stolen.
    assert _intent("Tell me about your remote work experience") == "resume"
    assert _intent("Tell me about your freelance experience.") == "resume"


def test_expertise_and_tools_questions_route_to_skills():
    # Visitors ask about the stack without naming a tool: "What is
    # your expertise?", "What tools do you use most often?"
    # (knowledge-base FAQ Q3), "What programming languages do you
    # know?" and "What databases do you use?" carried no skills
    # keyword and fell through to the generic reply.
    for query in [
        "What is your expertise?",
        "What do you specialize in?",
        "What are your strengths?",
        "What tools do you use most often?",
        "What programming languages do you know?",
        "Which programming languages do you use?",
        "What databases do you use?",
    ]:
        assert _intent(query) == "skills", query
    # Phrase-scoped only: general questions must not be stolen.
    assert "I can help you explore" in get_local_response(
        "What is a database?"
    ).ai_text


def test_noor_code_review_small_routes_to_its_own_facts_not_tiny():
    # Small (29 Dec 2026) is newer than Tiny, but the generic
    # "noor code review" branch answered Small questions with
    # Tiny's synthetic-data facts.
    for query in ["What is Noor Code Review Small?", "Tell me about Noor Code Review Small v1.0"]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-code-review-small-v1.0" in reply.ai_text
        assert "17,088,774" in reply.ai_text
        assert "2,598,150" not in reply.ai_text
    prompt = backend_main.get_system_prompt()
    assert "Noor Code Review Small" in prompt
    assert "17,088,774" in prompt


def test_noor_code_review_medium_routes_to_its_own_facts_not_tiny_or_small():
    # Medium (31 Dec 2026) is newer than Small and Tiny, but the
    # generic "noor code review" branch answered Medium questions
    # with Tiny's synthetic-data facts. 0.6554 is the calibrated
    # test macro-F1; the reply must not carry Small's or Tiny's
    # parameter counts.
    for query in ["What is Noor Code Review Medium?", "Tell me about Noor Code Review Medium v1.0"]:
        reply = get_local_response(query)
        assert reply.intent == "general"
        assert "noor-code-review-medium-v1.0" in reply.ai_text
        assert "38,067,204" in reply.ai_text
        assert "0.6554" in reply.ai_text
        assert "17,088,774" not in reply.ai_text
        assert "2,598,150" not in reply.ai_text
    prompt = backend_main.get_system_prompt()
    assert "Noor Code Review Medium" in prompt
    assert "38,067,204" in prompt
