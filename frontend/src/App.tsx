import React, { useState, useEffect, useRef } from 'react';
import { ArrowRight, ArrowUpRight, Info, Briefcase, Code2, UserPlus, User, FileText, X, ChevronLeft, ChevronRight, Sun, Moon } from 'lucide-react';
import { motion, AnimatePresence, useMotionValue, useTransform, useSpring, type MotionValue } from 'framer-motion';
import { projectsData, type Project } from './data/projects';
import { skillsData } from './data/skills';
import FluidCursor from './components/FluidCursor';
import ExperienceTimeline from './components/ExperienceTimeline';
import { useTypewriterPlaceholder } from './hooks/useTypewriterPlaceholder';

type ViewState = 'landing' | 'chat';

// The backend rejects queries over 2000 chars (ChatRequest.query
// max_length=2000) with a 422, which the chat fetch treats as a failed
// request and silently answers with the local fallback — so a long
// paste lost its LLM answer with no sign why. Cap both chat inputs at
// the same limit so an over-long query can never be sent.
const MAX_QUERY_LENGTH = 2000;

// crypto.randomUUID() is only available in secure contexts (HTTPS or
// localhost); on plain-HTTP origins it is undefined and creating a chat
// message would crash. Fall back to a timestamp + random suffix there.
function newMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ChatMessage {
  id: string;
  query: string;
  type: 'projects' | 'skills' | 'resume' | 'general' | 'me' | 'contact';
  title: string;
  ai_text?: string;
}

function MemojiAvatar({ type, className = "" }: { type: 'landing' | 'chat'; className?: string }) {
  const [hasError, setHasError] = useState(false);
  
  const fallbackEmoji = type === 'landing' ? '🙋🏽‍♂️' : '👨🏽‍💻';
  const imgSrc = type === 'landing' ? '/assets/memoji/landing.png' : '/assets/memoji/chat.png';
  
  if (hasError) {
    return <span className={`${className} flex items-center justify-center`}>{fallbackEmoji}</span>;
  }
  
  return (
    <img 
      src={imgSrc} 
      alt={`${type} memoji`} 
      className={`${className} object-contain`}
      onError={() => setHasError(true)}
    />
  );
}

function ProfileImage({ className = "" }: { className?: string }) {
  const [hasError, setHasError] = useState(false);
  
  if (hasError) {
    // The fallback used to render the exact same ui-avatars URL that just
    // failed, leaving a broken-image icon when that service is down.
    // Render initials instead, like ProjectImage's exhausted state.
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-100 text-slate-400`}
        role="img"
        aria-label="Noorullah Zamindar"
      >
        <span className="text-4xl font-bold select-none">NZ</span>
      </div>
    );
  }
  
  return (
    <img 
      src="https://ui-avatars.com/api/?name=Noorullah+Zamindar&size=256&background=f1f5f9&color=334155" 
      alt="Noorullah Zamindar" 
      className={className}
      onError={() => setHasError(true)}
    />
  );
}

interface ProjectImageProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
}

function ProjectImage({ src, fallbackSrc, alt, className = "" }: ProjectImageProps) {
  const [imgSrc, setImgSrc] = useState(src);
  const [exhausted, setExhausted] = useState(false);

  // Reset the image when the source changes. This is the render-time
  // adjustment React documents for "adjusting state when a prop
  // changes": doing it in an effect instead triggered a cascading
  // render on every source change.
  const [prevSrc, setPrevSrc] = useState(src);
  if (prevSrc !== src) {
    setPrevSrc(src);
    setImgSrc(src);
    setExhausted(false);
  }

  if (exhausted) {
    // Both the primary and fallback sources failed: render a labeled
    // initials placeholder instead of a broken-image icon.
    const initials = alt.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-100 text-slate-400`}
        role="img"
        aria-label={alt}
      >
        <span className="text-4xl font-bold select-none">{initials}</span>
      </div>
    );
  }

  return (
    <img
      src={imgSrc}
      alt={alt}
      className={className}
      onError={() => {
        if (fallbackSrc && imgSrc !== fallbackSrc) {
          setImgSrc(fallbackSrc);
        } else {
          setExhausted(true);
        }
      }}
    />
  );
}

interface StreamingTextProps {
  text: string;
  speed?: number;
  renderText: (t: string) => React.ReactNode;
}

function StreamingText({ text, speed = 8, renderText }: StreamingTextProps) {
  const [displayedText, setDisplayedText] = useState('');
  // Respect prefers-reduced-motion, like FluidCursor already does:
  // at 8ms per character a long answer (the backend caps replies at
  // 4000 characters) takes ~32 seconds to finish streaming, so a
  // visitor who asked the OS for reduced motion got the slowest,
  // most animated reading experience instead of the full text at once.
  const [prefersReducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Restart the typing animation when the text changes, with the same
  // render-time adjustment as ProjectImage above: resetting in the
  // effect instead caused a cascading render on every new answer.
  const [prevText, setPrevText] = useState(text);
  if (prevText !== text) {
    setPrevText(text);
    setDisplayedText('');
  }

  useEffect(() => {
    if (!text || prefersReducedMotion) return;

    let currentIndex = 0;
    const interval = setInterval(() => {
      currentIndex++;
      setDisplayedText(text.slice(0, currentIndex));
      if (currentIndex >= text.length) {
        clearInterval(interval);
      }
    }, speed);

    return () => clearInterval(interval);
  }, [text, speed, prefersReducedMotion]);

  if (prefersReducedMotion) {
    return <>{renderText(text)}</>;
  }

  return <>{renderText(displayedText)}</>;
}

// Single source of truth for the card title shown per chat intent.
// The live-API and offline-fallback branches used to map these separately
// and drifted apart (live replies never got the "Contact" title).
function intentTitle(intent: string): string {
  const titles: Record<string, string> = {
    projects: "My Projects",
    skills: "Skills & Expertise",
    resume: "Professional Experience",
    me: "About Me",
    contact: "Contact",
  };
  return titles[intent] ?? "Response";
}

// Word-boundary keyword matching, ported from the backend's
// `_matches_any` in backend/main.py: plain substring matching
// misrouted queries — "machine learning" contains "learn", so it hit
// the education branch instead of skills, and "bottom" contains "bot",
// so it hit projects. Word boundaries keep multi-word phrases working
// ("email agent", "machine learning") while rejecting those partial-word
// hits; a trailing "s" is allowed so plurals ("projects", "skills")
// still match their singular keyword. Phrases get the same treatment
// on their last word, in both directions: they used to match exactly,
// so "traffic signs" and "phone numbers" missed their singular
// phrase keywords, while "REST API" and "AI agent" missed the plural
// phrase keywords ("rest apis", "ai agents"). A phrase ending in "s"
// therefore makes that final "s" optional — except "noor news", whose
// final "s" is not a plural ("Noor new model" must not claim it).
// A hyphen is a word boundary to
// regex \b, but not to this matcher: "learn" inside "scikit-learn" is
// part of one token, so it must not hit the education branch —
// otherwise "Do you know scikit-learn?" answered with his degrees
// instead of the skills card. Keep in parity with the backend.
function escapeRegExp(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesAny(query: string, words: string[]): boolean {
  return words.some((word) => {
    const escaped = escapeRegExp(word);
    const pluralised =
      word.includes(" ") && word.endsWith("s") && word !== "noor news"
        ? `${escaped.slice(0, -1)}s?`
        : `${escaped}s?`;
    const pattern = `(?<![\\w-])${pluralised}(?![\\w-])`;
    return new RegExp(pattern).test(query);
  });
}

function getLocalPortfolioReply(query: string): { intent: ChatMessage['type']; ai_text: string } {
  const q = query.toLowerCase();

  // Check projects before contact, like the backend's local fallback:
  // project names contain contact keywords ("AI Email Auto-Responder
  // Agent" contains "email", "show my GitHub projects" contains
  // "github"), and those queries used to misroute to the contact card.
  // 'auto-responder'/'responder' added for parity with the backend: the
  // project name "AI Email Auto-Responder Agent" contains neither
  // 'email agent' nor 'bot', so it used to fall through to the contact
  // branch below (it contains 'email') instead of projects.
  // 'chatbot' added for parity with the backend: "tell me about your
  // chatbot" used to fall through to the About Me branch ("about"
  // matches) instead of projects, because \bbot\b does not match
  // inside "chatbot".
  // 'traffic sign' / 'sign classifier' / 'sign classification' added
  // for parity with the backend: "Tell me about the traffic sign
  // classifier" contains "about", so without them it fell through to
  // the About Me branch instead of projects. The social-media
  // phrases mirror the backend for the displayed "AI Social Media
  // Auto-Post Generator" project; phrase-scoped so "What is social
  // media?" stays a general question.
  // Noor Emotion Tiny v1.0 (published 21 December 2026) must be
  // checked before the projects branch, like the backend: bare
  // 'emotion' there is for the Facial Emotion Recognition System,
  // so "What is Noor Emotion Tiny?" showed the projects carousel
  // instead of the model facts.
  if (matchesAny(q, ['noor emotion'])) {
    return { intent: 'general', ai_text: "Noor Emotion Tiny v1.0 is a small emotion-classification model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 6,249,735 parameters, trained on GoEmotions with 7 labels, test accuracy 0.6512, macro-F1 0.5972. It was published on Hugging Face on 21 December 2026: https://huggingface.co/Noor-Khan/noor-emotion-tiny-v1.0" };
  }

  // Noor News Small v1.0 (published 24 December 2026) had no
  // branch, like the backend: "What is Noor News Small?" fell
  // through to the generic reply and "Tell me about Noor News
  // Small" hit the About Me branch on "about". No bare "news":
  // "What is the news today?" is a general question.
  if (matchesAny(q, ['noor news'])) {
    return { intent: 'general', ai_text: "Noor News Small v1.0 is a small news-classification model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 27,988,394 parameters, classifying HuffPost news into 42 categories, test accuracy 0.6255, macro-F1 0.5200. It was published on Hugging Face on 24 December 2026: https://huggingface.co/Noor-Khan/noor-news-small-v1.0" };
  }

  // Noor Sentiment Small v1.0 (published 26 December 2026) had no
  // branch, like the backend: "What is Noor Sentiment Small?" fell
  // through to the generic reply and "Tell me about Noor Sentiment
  // Small" hit the About Me branch on "about". No bare "sentiment":
  // "What is sentiment analysis?" is a general question.
  if (matchesAny(q, ['noor sentiment'])) {
    return { intent: 'general', ai_text: "Noor Sentiment Small v1.0 is a small sentiment-classification model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 37,446,658 parameters, trained on Amazon Polarity, test accuracy 0.913, macro-F1 0.913. It was published on Hugging Face on 26 December 2026: https://huggingface.co/Noor-Khan/noor-sentiment-small-v1.0" };
  }

  // Noor Code Review Tiny v1.0 (published 28 December 2026) had no
  // branch, like the backend, and the 'noor code' branch below
  // claimed its name, so asking about it answered with Noor Code
  // Tiny's facts (a different model). No bare "code review", and
  // the 1.0 scores are stated as synthetic-data-only, like the
  // backend.
  if (matchesAny(q, ['noor code review'])) {
    return { intent: 'general', ai_text: "Noor Code Review Tiny v1.0 is a small code-review model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 2,598,150 parameters, trained on original synthetic CC0 data, test accuracy 1.0 and macro-F1 1.0 on that synthetic data only (not a production result). It was published on Hugging Face on 28 December 2026: https://huggingface.co/Noor-Khan/noor-code-review-tiny-v1.0" };
  }

  if (matchesAny(q, ['project', 'portfolio', 'emotion', 'email agent', 'auto-responder', 'responder', 'bot', 'chatbot', 'invoice', 'reservation', 'pos', 'traffic sign', 'sign classifier', 'sign classification', 'social media auto-post', 'auto-post generator', 'social media generator'])) {
    return {
      intent: 'projects',
      ai_text: "I have loaded Noorullah's project portfolio above, including AI automation, machine learning, chatbot, OCR, web app, and POS analytics work."
    };
  }

  // Skill chips ask "Tell me about your experience with X." for every
  // skill in skills.ts, but Make/GitHub/Teaching/Documentation are
  // ordinary words (no bare keywords) and 'github' is a contact
  // keyword below, so those four chips misrouted. The chip phrase
  // form is unambiguous; check it before contact, like the backend.
  if (matchesAny(q, ['experience with make', 'experience with github', 'experience with teaching', 'experience with documentation'])) {
    return {
      intent: 'skills',
      ai_text: "Noorullah's core strengths are Python, data science, machine learning, deep learning, computer vision, PyTorch, YOLO object detection, AI automation, Flask, Django, SQL, dashboards, and workflow tools like Zapier, Make, and n8n."
    };
  }

  // Natural contact phrasings added for parity with the backend:
  // "What's your phone number?", "How can I get in touch?" and "How
  // do I reach you?" carried none of the keywords and fell through to
  // the generic reply instead of showing the contact card. Phrases
  // only, no bare 'phone'/'whatsapp', so questions about the WhatsApp
  // support-bot project still route to projects above.
  // Hiring/availability phrases mirror the backend: "Can I hire
  // you?" / "Are you open to work?" belong on the contact card
  // (wording below makes no availability claim). Phrases only, no
  // bare 'hire'/'available'/'freelance'.
  // Pricing, services and start-date phrases mirror the backend
  // too: "How much do you charge?", "What services do you offer?",
  // "When can you start?" and "Are you open to remote work?" fell
  // through to the generic reply. Phrase-scoped, no bare 'remote
  // work', so remote-work experience questions keep routing to
  // resume, like the backend.
  if (matchesAny(q, ['contact', 'email', 'linkedin', 'github', 'phone number', 'whatsapp number', 'get in touch', 'reach you', 'reach him', 'hire you', 'hire him', 'hire noorullah', 'available for work', 'available for hire', 'available for freelance', 'available to work', 'open to work', 'open for work', 'open to freelance', 'work with you', 'work with him', 'how much do you charge', 'how much does he charge', 'your rates', 'his rates', 'your pricing', 'his pricing', 'services do you offer', 'services does he offer', 'your services', 'his services', 'your availability', 'his availability', 'when can you start', 'when can he start', 'open to remote work', 'available for remote work', 'work remotely'])) {
    // Same wording the backend's local fallback and the LLM system prompt use,
    // so offline replies don't drift between the frontend and backend copies.
    return {
      intent: 'contact',
      ai_text: "You can reach Noorullah through the contact info above. Feel free to message him anytime. What's on your mind?"
    };
  }

  // Location questions, mirroring the backend router: "Where are you
  // based?" / "Where do you live?" matched no branch and got the
  // generic reply, even though the landing page states Kabul,
  // Afghanistan. Phrase forms only, like the backend.
  if (matchesAny(q, ['where are you based', 'where do you live', 'where are you from', 'your location'])) {
    return {
      intent: 'general',
      ai_text: "Noorullah is based in Kabul, Afghanistan."
    };
  }

  // Employer-name questions, mirroring the backend router: "Tell me
  // about Islamic Relief" hit the About Me branch on "about", "What
  // did you do at AMHTC?" fell through to the generic reply, and
  // "What did you do at Ghazi Amanullah Khan University?" hit the
  // education branch below on "university". Employer names belong on
  // the experience timeline, checked before education like the backend.
  if (matchesAny(q, ['islamic relief', 'amhtc', 'ghazi amanullah', 'io global'])) {
    return {
      intent: 'resume',
      ai_text: "I have displayed Noorullah's professional timeline above, covering AI training, data science, system management, teaching, freelancing, and technical support roles."
    };
  }

  // 'educational background' / 'academic background' / 'qualification'
  // added for parity with the backend: "What are your qualifications?"
  // fell through to the generic reply instead of his degrees.
  if (matchesAny(q, ['education', 'educational background', 'academic background', 'qualification', 'university', 'study', 'studied', 'learn', 'college', 'school', 'degree', 'bachelor', 'rana', 'alagappa', 'storai'])) {
    return {
      intent: 'general',
      ai_text: "Noorullah studied Bachelor of Computer Science in Software Engineering at Rana University, Afghanistan. He is also pursuing a Bachelor of Business Administration at Alagappa University, India through an ICCR scholarship. He completed a Diploma in English Language at Storai Institute, Afghanistan, and high school at Abdul Qayum Wardak High School, Afghanistan."
    };
  }

  // 'deep learning', 'data science', 'computer vision', 'neural' and
  // 'nlp' are core parts of his stack, but none was a skills keyword:
  // "What is deep learning?" fell through to the generic reply, and
  // "Tell me about data science" hit the 'about' branch and showed the
  // About Me card instead of the skills card. The same gap covered the
  // rest of the stack — "Do you know SQL?", "Do you know TensorFlow?",
  // "What is RAG?", "Do you use n8n?" — and "experience with Power
  // BI" hit the resume branch on the word "experience" instead.
  // No bare 'make': it is an ordinary word. Keep in parity with the
  // backend router.
  // Expertise/tools/languages/databases phrases mirror the backend:
  // "What is your expertise?", "What tools do you use most often?",
  // "What programming languages do you know?" and "What databases
  // do you use?" fell through to the generic reply. Phrase forms
  // only, so "What is a database?" stays a general question.
  if (matchesAny(q, ['skill', 'stack', 'technology', 'python', 'machine learning', 'deep learning', 'data science', 'computer vision', 'neural', 'nlp', 'automation', 'pytorch', 'django', 'yolo', 'sql', 'tensorflow', 'keras', 'scikit-learn', 'sklearn', 'flask', 'power bi', 'tableau', 'rag', 'llm', 'n8n', 'zapier', 'opencv', 'pandas', 'numpy', 'scipy', 'matplotlib', 'classification', 'regression', 'clustering', 'forecasting', 'ai agents', 'webhook', 'rest apis', 'html', 'css', 'bootstrap', 'tailwind', 'mysql', 'sqlite', 'dashboard', 'reporting', 'git', 'vs code', 'anaconda', 'colab', 'your expertise', 'his expertise', 'specialize in', 'specialise in', 'your strengths', 'his strengths', 'tools do you use', 'tools does he use', 'programming languages do you', 'programming languages does he', 'databases do you use', 'databases does he use'])) {
    return {
      intent: 'skills',
      ai_text: "Noorullah's core strengths are Python, data science, machine learning, deep learning, computer vision, PyTorch, YOLO object detection, AI automation, Flask, Django, SQL, dashboards, and workflow tools like Zapier, Make, and n8n."
    };
  }

  // Bare "work" used to sit in this list, so "How does it work?" (work
  // as a verb) routed to the resume timeline instead of a general
  // answer. Keep only the employment phrases, like the backend.
  // 'cv' / 'curriculum vitae' added for parity with the backend:
  // "Can I see your CV?" fell through to the generic reply even
  // though the Portfolio site has a Download CV button.
  // Work-history phrases mirror the backend: "Where have you
  // worked?" / "Who have you worked for?" / "Where do you work
  // now?" got the generic reply instead of the timeline. Phrases
  // only, still no bare 'work'/'worked'.
  if (matchesAny(q, ['experience', 'resume', 'cv', 'curriculum vitae', 'work experience', 'work history', 'employment history', 'work background', 'where have you worked', 'where did you work', 'where do you work', 'worked for', 'job', 'trainer', 'undp'])) {
    return {
      intent: 'resume',
      ai_text: "I have displayed Noorullah's professional timeline above, covering AI training, data science, system management, teaching, freelancing, and technical support roles."
    };
  }

  // Questions about ARK AI used to fall through to the generic reply
  // (or the About Me card, since "tell me about ARK AI" contains
  // "about"). Answer them directly with the company facts, like the
  // backend router — and check this before the "about" branch below
  // so that phrasing cannot steal the question. No bare "ark": it is
  // an ordinary word ("What is Noah's Ark?" is a general question),
  // so only the "ark ai" phrase routes here, like the backend.
  if (matchesAny(q, ['ark ai', 'founder', 'startup', 'your company'])) {
    return {
      intent: 'general',
      ai_text: "ARK AI is Noorullah's AI-first technology company, founded in February 2023 and publicly launched in November 2026. Based in Los Angeles with a second branch in Kabul, it builds practical AI products such as document Q&A (Knowledge AI), dashboards, and automation workflows."
    };
  }

  // Questions about Knowledge AI, ARK AI's document Q&A product,
  // mirroring the backend router: asking about it directly fell
  // through to the generic reply, or the About Me card via "about".
  // Phrase only, no bare "knowledge", like the backend.
  if (matchesAny(q, ['knowledge ai'])) {
    return {
      intent: 'general',
      ai_text: "Knowledge AI is ARK AI's document Q&A product. ARK AI is Noorullah's AI-first technology company, founded in February 2023 and publicly launched in November 2026, based in Los Angeles with a second branch in Kabul."
    };
  }

  // Questions about the three models published 19-20 December 2026
  // (Noor Fashion Vision, Noor Digit Vision, Noor Code Tiny): none
  // had a branch, so "Tell me about Noor Fashion Vision" hit the
  // About Me card on "about" and "What is Noor Code Tiny?" fell
  // through to the generic reply. No bare "fashion"/"digit"/"code",
  // like the backend.
  if (matchesAny(q, ['noor fashion'])) {
    return { intent: 'general', ai_text: "Noor Fashion Vision v1.0 is a small vision model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 870,122 parameters, accuracy 0.9469. It was published on Hugging Face on 19 December 2026: https://huggingface.co/Noor-Khan/noor-fashion-vision-v1.0" };
  }
  if (matchesAny(q, ['noor digit'])) {
    return { intent: 'general', ai_text: "Noor Digit Vision v1.0 is a small vision model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 323,890 parameters, accuracy 0.9963. It was published on Hugging Face on 19 December 2026: https://huggingface.co/Noor-Khan/noor-digit-vision-v1.0" };
  }
  if (matchesAny(q, ['noor code'])) {
    return { intent: 'general', ai_text: "Noor Code Tiny v1.0 is a small code model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027) — 14,469,120 parameters, validation loss 0.7323 (perplexity 2.0798). It was published on Hugging Face on 20 December 2026: https://huggingface.co/Noor-Khan/noor-code-tiny-v1.0" };
  }

  // Questions about Noor Math Tiny v1.0: a small from-scratch
  // arithmetic model published on Hugging Face on 11 December 2026.
  // Checked before the "about" branch for the same reason as the
  // other models. No bare "math": "What is math?" is a general
  // question, not one about the model, like the backend.
  if (matchesAny(q, ['noor math'])) {
    return {
      intent: 'general',
      ai_text: "Noor Math Tiny v1.0 is a small arithmetic model built from scratch as part of Noorullah's 90-day model program (24 November 2026 – 22 February 2027). It was published on Hugging Face on 11 December 2026: https://huggingface.co/Noor-Khan/noor-math-tiny-v1.0 — test exact-match 0.88975 overall (addition 0.999, subtraction 0.998, multiplication 0.646, division 0.916)."
    };
  }

  // Questions about Noor PSD v1.0, the sixth model in the program:
  // a from-scratch language model for writing Python drone scripts,
  // built to run on a regular computer rather than a Jetson board.
  // It is still in progress and NOT published, so the reply states
  // no evaluation results and no Hugging Face link: none are
  // published yet. Checked before the "about" branch for the same
  // reason as the other models. No bare "psd": PSD is also a
  // Photoshop file format, so "What is a PSD file?" is a general
  // question — only the model name routes here, like the backend.
  if (matchesAny(q, ['noor psd'])) {
    return {
      intent: 'general',
      ai_text: "Noor PSD v1.0 is the sixth project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a from-scratch language model for writing Python drone scripts, built to run on a regular computer rather than a Jetson board. It is still in progress and has not been published on Hugging Face yet."
    };
  }

  // Questions about Noor Medium v1.0, the fifth model in the program:
  // a ~50-million-parameter decoder-only Transformer built from
  // scratch on TinyStories and published on Hugging Face on 7
  // December 2026. Checked before the "about" branch for the same
  // reason as Noor Nano ("tell me about Noor Medium" contains
  // "about"). No "language model" keyword and no bare "medium":
  // "What is a language model?" and "What is a medium?" are general
  // questions, not questions about his model — only the model name
  // routes here.
  if (matchesAny(q, ['noor medium'])) {
    return {
      intent: 'general',
      ai_text: "Noor Medium v1.0 is the fifth project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~50-million-parameter decoder-only Transformer built from scratch on 300,000 TinyStories (50,353,152 parameters) — 10 layers, d_model 512, 8 heads, SwiGLU d_ff 2048. It was trained and evaluated locally on his own hardware (RTX 5060) — 3,967 steps, final validation loss 1.8202 (perplexity 6.17), evaluation loss 1.8115 (perplexity 6.12), beating Noor Mini v1.0 (1.9098 / 6.75) on the same data — and published on Hugging Face on 7 December 2026: https://huggingface.co/Noor-Khan/noor-medium-v1.0"
    };
  }

  // Questions about Noor Vision v1.0, the fourth model in the program:
  // a Vision Transformer built from scratch on CIFAR-10 and published
  // on Hugging Face. Checked before the "about" branch for the same
  // reason as Noor Nano ("tell me about Noor Vision" contains
  // "about"). No "language model" keyword, for the same reason as the
  // backend. This branch sits after the skills branch, so a "computer
  // vision" question still routes to skills first. No bare "vision":
  // "What is your vision for AI?" is a general question about his
  // outlook, not about the model — only the model name, "vision
  // model" as a phrase, and the technical terms route here.
  if (matchesAny(q, ['noor vision', 'vision model', 'cifar', 'vit', 'vision transformer'])) {
    return {
      intent: 'general',
      ai_text: "Noor Vision v1.0 is the fourth project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~4.8-million-parameter Vision Transformer built from scratch on CIFAR-10 (4,771,082 parameters) — the program's first vision model. It was trained and evaluated locally on his own hardware — 6 layers, d_model 256, 8 heads, patch 4x4, 50 epochs, best validation accuracy 0.7534 (75.34%) and test accuracy 0.7542 (75.42%) — and published on Hugging Face on 29 November 2026: https://huggingface.co/Noor-Khan/noor-vision-v1.0"
    };
  }

  // Questions about Noor Wiki v1.0, the third model in the program:
  // a decoder-only Transformer built from scratch on WikiText-2 and
  // published on Hugging Face. Checked before the "about" branch for
  // the same reason as Noor Nano ("tell me about Noor Wiki" contains
  // "about"). No "language model" keyword, for the same reason as the
  // backend: "What is a language model?" is a general question, not
  // one about his model. No bare "wiki": "What is a wiki?" is a
  // general question, not a question about the model.
  if (matchesAny(q, ['noor wiki', 'wikitext'])) {
    return {
      intent: 'general',
      ai_text: "Noor Wiki v1.0 is the third project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~25-million-parameter decoder-only Transformer built from scratch on WikiText-2 (25,178,880 parameters), the program's first model trained on a dataset other than TinyStories. It was trained and evaluated locally on his own hardware (RTX 5060) — 165 steps in about 2 minutes, validation loss 6.1644 (perplexity 475.52), test loss 6.1804 (perplexity 483.16) — and published on Hugging Face: https://huggingface.co/Noor-Khan/noor-wiki-v1.0"
    };
  }

  // Questions about Noor Mini v1.0, the second model in the program:
  // trained and evaluated locally and published on Hugging Face on
  // 25 November 2026. Checked before the "about" branch for the same
  // reason as Noor Nano ("tell me about Noor Mini" contains "about").
  // No bare "mini": it is an ordinary adjective ("a mini project"
  // routes to projects via "project"), so only the model name routes
  // here.
  if (matchesAny(q, ['noor mini'])) {
    return {
      intent: 'general',
      ai_text: "Noor Mini v1.0 is the second project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~25-million-parameter causal language model (8 layers, d_model 384) built from scratch on 300,000 TinyStories, 1 epoch. It was trained and evaluated locally on his own hardware (RTX 4060) — 3,967 steps, validation loss 1.9098 (perplexity 6.75), test loss 1.8754 (perplexity 6.52) — and published on Hugging Face on 25 November 2026: https://huggingface.co/Noor-Khan/noor-mini-v1.0"
    };
  }

  // Questions about Noor Nano / the model program used to fall through
  // to the generic reply (or the About Me card, since "tell me about
  // Noor Nano" contains "about"). Answer them directly with the program
  // facts, like the backend router — and check this before the "about"
  // branch below so that phrasing cannot steal the question. No
  // "language model" keyword, for the same reason as the backend:
  // "What is a language model?" is a general question, not one about
  // his model. No bare "nano" either: "What does nano mean?" is a
  // general question, not one about Noor Nano — only the model name
  // routes here, like the backend.
  if (matchesAny(q, ['noor nano', 'tiny stories', 'own model', 'your model', 'model program'])) {
    return {
      intent: 'general',
      ai_text: "Noor Nano v1.0 is the first project in Noorullah's 90-day model program (24 November 2026 – 22 February 2027): a ~10-million-parameter causal language model built from scratch on TinyStories (10,492,416 parameters). It was trained and evaluated locally on his own hardware (RTX 4060) and published on Hugging Face: https://huggingface.co/Noor-Khan/noor-nano-v1.0 — final validation loss 2.3894 (perplexity 10.91), test loss 2.3431 (perplexity 10.41)."
    };
  }

  // "What is your latest model?" fell through to the generic
  // reply, like the backend: "your model" (singular, in the Noor
  // Nano branch above) does not match across "latest". As of
  // 29 December 2026 the most recent publication is Noor Code
  // Review Tiny v1.0 (28 December); update this branch when a newer
  // model is published. Phrase-scoped to "model" so "What is your latest
  // project?" still routes to projects above.
  if (matchesAny(q, ['latest model', 'newest model', 'most recent model'])) {
    return { intent: 'general', ai_text: "Noorullah's most recently published model is Noor Code Review Tiny v1.0, a small code-review model built from scratch as part of his 90-day model program (24 November 2026 – 22 February 2027) — 2,598,150 parameters, trained on original synthetic CC0 data, test accuracy 1.0 and macro-F1 1.0 on that synthetic data only (not a production result). It was published on Hugging Face on 28 December 2026: https://huggingface.co/Noor-Khan/noor-code-review-tiny-v1.0" };
  }

  // Questions about his models as a whole, or his Hugging Face
  // profile, fell through to the generic reply: only individual
  // model names and "your model" (singular) routed anywhere, so
  // "Show me your models" and "What is your Hugging Face profile?"
  // never mentioned the published models. Checked after every
  // specific-model branch above, like the backend, and
  // phrase-scoped so "What is Hugging Face?" stays a general
  // question.
  if (matchesAny(q, ['your models', 'models have you', 'models did you', 'hugging face profile', 'your hugging face'])) {
    return {
      intent: 'general',
      ai_text: "Noorullah publishes his from-scratch models on Hugging Face as @Noor-Khan: https://huggingface.co/Noor-Khan — including Noor Nano, Noor Mini, Noor Wiki, Noor Vision, Noor Medium, Noor Math Tiny, Noor Fashion Vision, Noor Digit Vision, Noor Code Tiny, Noor Emotion Tiny, Noor News Small, Noor Sentiment Small and Noor Code Review Tiny v1.0, all part of his 90-day model program (24 November 2026 – 22 February 2027). Ask about any of them by name for the details."
    };
  }

  // "What is your name?" used to fall through to the generic reply
  // even though it is an about-me question. "your name" as a phrase
  // is safe here: project questions ("what is the name of the ...")
  // are caught by the projects branch first, and "your company" by
  // the ARK AI branch above. Keep in parity with the backend router.
  // Role/profession/background phrases mirror the backend: "What do
  // you do for a living?" / "What is your current role?" / "What is
  // your background?" fell through to the generic reply. This branch
  // sits after education/resume, so "educational background" and
  // "work background" keep their earlier answers, like the backend.
  if (matchesAny(q, ['about', 'yourself', 'who are you', 'noorullah', 'your name', 'what do you do for a living', 'what does he do for a living', 'your current role', 'his current role', 'your profession', 'his profession', 'your background', 'his background'])) {
    return {
      intent: 'me',
      ai_text: "You can see a quick summary of Noorullah's background above. Ask about his AI projects, teaching experience, automation work, or data science stack."
    };
  }

  // A bare greeting used to fall through to the generic "I can help you
  // explore..." reply. Same ordering rule as the backend: only after
  // every intent branch above, so "Hi, show me your projects" still
  // routes to projects, and "hi" needs a strict \bhi\b so "his" in
  // "what is his experience" does not match.
  if (matchesAny(q, ['hello', 'hey', 'salam', 'good morning', 'good afternoon', 'good evening']) || /\bhi\b/.test(q)) {
    return {
      intent: 'general',
      ai_text: "Hello! Great to meet you. Ask me anything about Noorullah's AI projects, experience, skills, or how to reach him."
    };
  }

  return {
    intent: 'general',
    ai_text: "I can help you explore Noorullah Zamindar's AI/data science profile, projects, skills, experience, education, and contact details."
  };
}

export default function App() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [viewState, setViewState] = useState<ViewState>('landing');
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isTyping, setIsTyping] = useState(false);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  // Guard against concurrent handleQuery calls: chatHistory inside the
  // handler is the stale render value, so a second submit before the
  // first round-trip re-renders would compute its carousel index and
  // LLM history from the pre-first-query list. A ref (not state) is
  // needed because isTyping is equally stale within the same render.
  const queryInFlight = useRef(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    // localStorage throws when storage is blocked (some private modes);
    // a theme read must never crash the whole app on first render.
    try {
      const saved = localStorage.getItem('theme');
      return (saved === 'dark' || saved === 'light') ? saved : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // Storage blocked: the theme still applies for this visit, it
      // just won't persist to the next one.
    }
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark');
    }
  }, [theme]);

  const handleQuery = async (query: string, typeHint: ChatMessage['type'] = 'general') => {
    if (queryInFlight.current) return;
    queryInFlight.current = true;
    if (viewState === 'landing') {
      setViewState('chat');
    }

    const normalizedQuery = query.toLowerCase().trim();
    // Only an actual theme command switches the theme: a substring match
    // also fired on questions that merely mention it ("What is dark
    // mode?", "How do I enable dark mode in VS Code?"), replying "Sure!
    // I have switched…" instead of answering. Anchor the whole query to
    // an imperative phrasing (or the bare "dark mode" / "light mode"
    // command) so questions fall through to the chat.
    const themeOrderMatch = normalizedQuery.match(/^(?:please\s+)?(?:(?:turn on|enable|switch to|go|activate)\s+(dark|light)(?:\s+mode)?|(dark|light)\s+mode|turn\s+(dark|light)(?:\s+mode)?\s+on)(?:\s+please)?[.!]?$/);
    const orderedTheme = themeOrderMatch ? (themeOrderMatch[1] ?? themeOrderMatch[2] ?? themeOrderMatch[3]) : null;
    const isDarkOrder = orderedTheme === 'dark';
    const isLightOrder = orderedTheme === 'light';

    if (isDarkOrder || isLightOrder) {
      setIsTyping(true);
      const targetTheme = isDarkOrder ? 'dark' : 'light';
      setTheme(targetTheme);
      
      const userMsg: ChatMessage = { 
        id: newMessageId(), 
        query, 
        type: 'general', 
        title: "Query" 
      };
      setChatHistory(prev => [...prev, userMsg]);
      setActiveIndex(chatHistory.length);

      setTimeout(() => {
        const aiMsg: ChatMessage = {
          id: newMessageId(),
          query: query,
          type: 'general',
          title: "Theme Switch",
          ai_text: `Sure! I have switched the portfolio theme to ${targetTheme} mode.`
        };
        setChatHistory(prev => [...prev, aiMsg]);
        setActiveIndex(chatHistory.length + 1);
        setIsTyping(false);
        queryInFlight.current = false;
      }, 1000);
      return;
    }
    
    setIsTyping(true);
    const userMsg: ChatMessage = { 
      id: newMessageId(), 
      query, 
      type: typeHint, 
      title: "Query" 
    };
    
    setChatHistory(prev => [...prev, userMsg]);
    setActiveIndex(chatHistory.length);
    
    try {
      // Enforce a minimum 1.5s typing animation for a realistic feel
      const minDelayPromise = new Promise(resolve => setTimeout(resolve, 1500));
      
      // Each exchange is stored as a pair of entries carrying the same
      // query: the user entry (no ai_text) and the AI entry (with
      // ai_text). Emit one history message per stored entry, or every
      // prior question reaches the LLM twice.
      const historyPayload = chatHistory.map(msg =>
        msg.ai_text
          ? { role: 'assistant', content: msg.ai_text }
          : { role: 'user', content: msg.query }
      );

      // Send only what the backend keeps: its validator trims history to
      // the most recent 30 messages, so an unbounded payload just grows
      // the request body in a long session.
      const trimmedHistory = historyPayload.slice(-30);

      // Strip trailing slashes: a VITE_API_URL copied from the browser
      // address bar ("https://backend.example.com/") made the fetch
      // below POST to "//api/chat", which the backend 404s -- every
      // question silently fell back to the local router. Same fix as
      // FRONTEND_URL on the backend.
      const apiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/+$/, '');
      // Abort a wedged backend instead of leaving the chat spinning forever;
      // the catch block below falls back to a local reply on timeout.
      const responsePromise = fetch(`${apiUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, history: trimmedHistory }),
        signal: AbortSignal.timeout(60000)
      });
      
      const [response] = await Promise.all([responsePromise, minDelayPromise]);

      // A 429 from the backend's 30/minute limiter used to fall into
      // the catch below and answer with a local reply, so a user
      // sending messages too fast got answers with no sign they were
      // rate-limited and kept retrying instead of waiting. The backend
      // sends Retry-After: 60 with the 429; surface it as its own
      // message instead of the offline fallback.
      if (response.status === 429) {
        const retryAfter = response.headers.get("Retry-After") ?? "60";
        const slowDownMsg: ChatMessage = {
          id: newMessageId(),
          query: query,
          type: 'general',
          title: 'Slow down',
          ai_text: `You're sending messages a bit too fast — please wait about ${retryAfter} seconds and try again.`
        };
        setChatHistory(prev => [...prev, slowDownMsg]);
        setActiveIndex(chatHistory.length + 1);
        return;
      }

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const data = await response.json();

      const responseTitle = intentTitle(data.intent);

      const aiMsg: ChatMessage = {
        id: newMessageId(),
        query: query,
        type: data.intent || 'general',
        title: responseTitle,
        ai_text: data.ai_text
      };
      
      setChatHistory(prev => [...prev, aiMsg]);
      setActiveIndex(chatHistory.length + 1);
    } catch (error) {
      console.error("Failed to fetch AI response", error);
      const fallback = getLocalPortfolioReply(query);
      const responseTitle = intentTitle(fallback.intent);

      const errorMsg: ChatMessage = {
        id: newMessageId(),
        query: query,
        type: fallback.intent,
        title: responseTitle,
        ai_text: fallback.ai_text
      };
      setChatHistory(prev => [...prev, errorMsg]);
      setActiveIndex(chatHistory.length + 1);
    } finally {
      setIsTyping(false);
      queryInFlight.current = false;
    }
  };

  return (
    <div className={`min-h-screen relative flex flex-col font-sans transition-colors duration-500 ${
      theme === 'dark' 
        ? 'bg-black text-slate-100' 
        : viewState === 'chat' ? 'bg-white text-slate-800' : 'bg-[#FDFDFD] text-slate-800'
    }`}>
      
      <AnimatePresence>
        {viewState === 'landing' && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }}
            className="fixed inset-0 z-0 pointer-events-none"
          >
            <div className={`absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full blur-[120px] transition-colors duration-500 ${theme === 'dark' ? 'bg-purple-900/10' : 'bg-purple-200/40'}`} />
            <div className={`absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full blur-[120px] transition-colors duration-500 ${theme === 'dark' ? 'bg-blue-900/10' : 'bg-blue-200/40'}`} />
            <div className={`absolute top-[20%] right-[10%] w-[30%] h-[30%] rounded-full blur-[100px] transition-colors duration-500 ${theme === 'dark' ? 'bg-orange-900/5' : 'bg-orange-100/40'}`} />
            <div className={`absolute bottom-16 sm:bottom-20 left-1/2 transform -translate-x-1/2 text-[7vw] sm:text-[5.5vw] md:text-[4.5vw] font-bold tracking-tighter whitespace-nowrap select-none transition-colors duration-500 ${
              theme === 'dark' ? 'text-zinc-800/30' : 'text-slate-200/40'
            }`}>
              Think deeply. Build simply.
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <header className="fixed top-0 left-0 right-0 w-full px-6 pt-6 pb-4 flex justify-between items-start z-40 pointer-events-none">
        <AnimatePresence>
          {viewState === 'chat' && (
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className={`absolute top-0 left-0 right-0 h-40 -z-10 pointer-events-none transition-colors duration-500 ${
                theme === 'dark' 
                  ? 'bg-gradient-to-b from-black via-black/95 to-transparent' 
                  : 'bg-gradient-to-b from-white via-white/95 to-transparent'
              }`}
            />
          )}
        </AnimatePresence>
        <div className="flex-1">
          <AnimatePresence>
            {viewState === 'landing' && (
              <motion.a 
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                href="https://noorullahzamindar-007.github.io/Portfolio/" 
                target="_blank" 
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-2 backdrop-blur-xl border shadow-[0_8px_32px_rgba(0,0,0,0.05)] px-5 py-2.5 rounded-full text-sm font-medium transition-all pointer-events-auto ${
                  theme === 'dark' 
                    ? 'bg-zinc-900/30 border-zinc-800/50 hover:bg-zinc-800/50 text-zinc-300' 
                    : 'bg-white/30 border-white/50 hover:bg-white/50 text-slate-700'
                }`}
              >
                <div className="w-6 h-6 bg-zinc-800 rounded-full flex items-center justify-center shadow-inner">
                   <FileText className="w-3 h-3 text-white" />
                </div>
                Resume <ArrowRight className="w-3 h-3 ml-1 opacity-70" />
              </motion.a>
            )}
          </AnimatePresence>
        </div>

        <div className="flex-1 flex justify-center pointer-events-auto">
          <AnimatePresence>
            {viewState === 'chat' && (
              <motion.button 
                onClick={() => setViewState('landing')}
                aria-label="Back to home" 
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
                className="w-16 h-16 md:w-20 md:h-20 flex items-center justify-center text-4xl md:text-5xl cursor-pointer bg-transparent border-0 outline-none select-none"
              >
                <MemojiAvatar type="chat" className="w-full h-full" />
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        
        <div className="flex-1 flex justify-end items-center gap-2.5 pointer-events-auto">
          <button 
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            onClick={() => setTheme(prev => prev === 'light' ? 'dark' : 'light')}
            className={`p-2.5 rounded-full transition-colors border border-transparent backdrop-blur-xl cursor-pointer ${
              theme === 'dark' 
                ? 'hover:bg-white/5 hover:border-zinc-800 text-amber-400' 
                : 'hover:bg-black/5 hover:border-slate-200 text-slate-600'
            }`}
          >
            {theme === 'light' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </button>
          <button 
            aria-label="About this portfolio"
            onClick={() => setIsModalOpen(true)}
            className={`p-2.5 rounded-full transition-colors border border-transparent backdrop-blur-xl cursor-pointer ${
              theme === 'dark' 
                ? 'hover:bg-white/5 hover:border-zinc-800 text-zinc-400' 
                : 'hover:bg-black/5 hover:border-slate-200 text-slate-600'
            }`}
          >
            <Info className="w-5 h-5" />
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center w-full z-10 relative">
        <AnimatePresence mode="wait">
          {viewState === 'landing' ? (
            <LandingView key="landing" onQuery={handleQuery} theme={theme} />
          ) : (
            <ChatView 
              key="chat" 
              history={chatHistory} 
              activeIndex={activeIndex} 
              setActiveIndex={setActiveIndex} 
              onQuery={handleQuery}
              isTyping={isTyping}
              onSelectProject={setSelectedProject}
              theme={theme}
            />
          )}
        </AnimatePresence>
      </main>
      
      <InfoModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        onContactClick={() => {
          setIsModalOpen(false);
          handleQuery("How can I contact you?", 'general');
        }}
        theme={theme} 
      />
      <ProjectModal project={selectedProject} onClose={() => setSelectedProject(null)} theme={theme} />
    </div>
  );
}

function LandingView({ onQuery, theme }: { onQuery: (q: string, t: ChatMessage['type']) => void, theme?: string }) {
  const [input, setInput] = useState('');
  const dynamicPlaceholder = useTypewriterPlaceholder([
    "Ask me anything...",
    "Ask me about Facial Emotion Recognition...",
    "What is Noorullah's AI stack?",
    "Tell me about your UNDP training experience...",
    "Show me your projects...",
    "How can I contact you?",
    "What are your skills?",
    "Turn on dark mode..."
  ]);

  const handleSubmit = () => {
    // Blank submits would fail the API's min-length validation and land on
    // the generic fallback; ignore them client-side instead.
    if (!input.trim()) return;
    onQuery(input, 'general');
  };

  return (
    <>
      <FluidCursor />
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20, filter: 'blur(10px)' }}
        transition={{ duration: 0.4 }}
        className="flex flex-col items-center justify-center w-full max-w-3xl mt-24 md:mt-32 px-4"
      >
        <div className="text-center mb-6">
          <h2 className={`text-2xl sm:text-3xl font-serif italic mb-3 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-300' : 'text-slate-700'}`}>Hey, I'm Noorullah Zamindar</h2>
          <h1 className={`text-5xl sm:text-7xl md:text-8xl font-serif font-bold tracking-tight transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'}`}>AI Engineer</h1>
        </div>

        <motion.div className="w-24 h-24 mb-8 flex items-center justify-center text-5xl">
          <MemojiAvatar type="landing" className="w-full h-full" />
        </motion.div>

        <div className="w-full relative max-w-xl mb-10">
          <input 
            type="text" 
            aria-label="Ask the AI assistant a question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
            placeholder={dynamicPlaceholder} 
            maxLength={MAX_QUERY_LENGTH}
            className={`w-full backdrop-blur-2xl border shadow-[0_8px_32px_rgba(0,0,0,0.06)] rounded-full py-4 pl-6 pr-14 text-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 transition-all placeholder:text-slate-500 ${
              theme === 'dark' 
                ? 'bg-zinc-900/40 border-zinc-800/60 text-zinc-100' 
                : 'bg-white/40 border-white/60 text-slate-800'
            }`}
          />
          <button 
            onClick={handleSubmit}
            aria-label="Send message"
            className="absolute right-2 top-2 bottom-2 aspect-square bg-blue-500 hover:bg-blue-600 rounded-full flex items-center justify-center text-white transition-colors shadow-md cursor-pointer"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap justify-center gap-3">
          <LandingPrompt icon={<User className="w-5 h-5 text-teal-600" />} label="Me" onClick={() => onQuery("Tell me about yourself.", 'me')} theme={theme} />
          <LandingPrompt icon={<Briefcase className="w-5 h-5 text-emerald-600" />} label="Projects" onClick={() => onQuery("Show me your projects.", 'projects')} theme={theme} />
          <LandingPrompt icon={<FileText className="w-5 h-5 text-violet-600" />} label="Experience" onClick={() => onQuery("Tell me about your work experience.", 'resume')} theme={theme} />
          <LandingPrompt icon={<Code2 className="w-5 h-5 text-indigo-600" />} label="Skills" onClick={() => onQuery("What are your skills?", 'skills')} theme={theme} />
          <LandingPrompt icon={<UserPlus className="w-5 h-5 text-amber-600" />} label="Contact" onClick={() => onQuery("How can I contact you?", 'general')} theme={theme} />
        </div>
      </motion.div>
    </>
  );
}

function LandingPrompt({ icon, label, onClick, theme }: { icon: React.ReactNode, label: string, onClick: () => void, theme?: string }) {
  return (
    <button 
      onClick={onClick}
      className={`flex items-center gap-2 backdrop-blur-xl border shadow-[0_8px_32px_rgba(0,0,0,0.04)] px-6 py-3 rounded-2xl hover:scale-105 hover:shadow-[0_8px_32px_rgba(0,0,0,0.08)] transition-all text-sm font-medium cursor-pointer ${
        theme === 'dark' 
          ? 'bg-zinc-900/30 border-zinc-800/50 hover:bg-zinc-800/50 text-zinc-300' 
          : 'bg-white/30 border-white/50 hover:bg-white/60 text-slate-700'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function ChatView({ 
  history, 
  activeIndex, 
  setActiveIndex,
  onQuery, 
  isTyping, 
  onSelectProject,
  theme
}: { 
  history: ChatMessage[], 
  activeIndex: number, 
  setActiveIndex: React.Dispatch<React.SetStateAction<number>>, 
  onQuery: (q: string, t: ChatMessage['type']) => void, 
  isTyping: boolean,
  onSelectProject: (p: Project) => void,
  theme?: string
}) {
  const [input, setInput] = useState('');
  const activeMessage = history[activeIndex];
  // The history keeps every exchange, but only the latest was ever
  // shown: step between answers so earlier ones are reachable. Each
  // exchange is two entries (a user message, then its AI answer), so
  // navigation moves two at a time and never lands on a bare user
  // message, which has no answer text to show.
  const answerCount = Math.floor(history.length / 2);
  const activeAnswer = Math.floor((activeIndex + 1) / 2);
  const dynamicPlaceholder = useTypewriterPlaceholder([
    "Ask me anything...",
    "Ask me about Facial Emotion Recognition...",
    "What is Noorullah's AI stack?",
    "Tell me about your UNDP training experience...",
    "Show me your projects...",
    "How can I contact you?",
    "What are your skills?",
    "Turn on dark mode..."
  ]);

  const renderChatText = (text: string) => {
    if (!text) return null;
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = text.split(urlRegex);
    return parts.map((part, index) => {
      // Do not use urlRegex.test() here: a /g/ regex is stateful and
      // its lastIndex makes every second URL fail the test and render
      // as plain text. Split parts are either URLs or they are not.
      if (part.startsWith('http://') || part.startsWith('https://')) {
        let cleanUrl = part;
        let trailingPunctuation = "";
        const trailingMatch = part.match(/[.,;:!?]+$/);
        if (trailingMatch) {
          cleanUrl = part.slice(0, -trailingMatch[0].length);
          trailingPunctuation = trailingMatch[0];
        }
        return (
          <span key={index}>
            <a 
              href={cleanUrl} 
              target="_blank" 
              rel="noopener noreferrer" 
              className="text-blue-600 hover:text-blue-700 hover:underline break-all font-semibold"
            >
              {cleanUrl}
            </a>
            {trailingPunctuation}
          </span>
        );
      }
      return part;
    });
  };

  const handleSubmit = () => {
    if (!input.trim()) return;
    onQuery(input, 'general');
    setInput('');
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="w-full flex-1 flex flex-col items-center pt-32 pb-6 px-4 relative"
    >
      <div className="w-full max-w-4xl flex-1 flex flex-col relative z-10 pb-40">
        
        <motion.div 
          initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="w-full flex justify-end mb-6"
        >
          <div className="bg-blue-600 text-white px-5 py-3 rounded-2xl rounded-br-sm shadow-sm text-[15px] font-medium max-w-[85%] leading-relaxed">
            {activeMessage?.query}
          </div>
        </motion.div>

        <AnimatePresence mode="wait">
          {isTyping ? (
            <motion.div 
              key="typing"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="w-full flex justify-start mb-6"
            >
              <div className={`flex items-center gap-1.5 px-5 py-4 shadow-sm rounded-2xl rounded-bl-sm w-fit transition-colors duration-500 ${
                theme === 'dark' ? 'bg-zinc-900 border border-zinc-800/80' : 'bg-slate-100'
              }`}>
                <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </motion.div>
          ) : (
            <motion.div 
              key="response"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="w-full flex flex-col"
            >
              {activeMessage?.type === 'me' && <MeProfile theme={theme} />}
              {activeMessage?.type === 'projects' && <ProjectsCarousel onSelectProject={onSelectProject} theme={theme} />}
              {activeMessage?.type === 'resume' && <ExperienceTimeline />}
              {activeMessage?.type === 'skills' && (
                <SkillsExpertise 
                  onSelectSkill={(skill) => onQuery(`Tell me about your experience with ${skill}.`, 'skills')} 
                  theme={theme}
                />
              )}
              {activeMessage?.type === 'contact' && <ContactCard theme={theme} />}

              {activeMessage?.ai_text ? (
                <div className="w-full flex justify-start mb-6">
                  <div className={`px-6 py-4 rounded-2xl rounded-bl-sm shadow-sm text-[15px] max-w-[85%] leading-relaxed whitespace-pre-line transition-colors duration-500 ${
                    theme === 'dark' 
                      ? 'bg-zinc-900 text-zinc-200 border border-zinc-800/80' 
                      : 'bg-slate-100 text-slate-800 border border-slate-200/50'
                  }`}>
                    <StreamingText key={activeMessage.id} text={activeMessage.ai_text} renderText={renderChatText} />
                  </div>
                </div>
              ) : (
                activeMessage?.type !== 'me' && activeMessage?.type !== 'projects' && activeMessage?.type !== 'resume' && activeMessage?.type !== 'skills' && activeMessage?.type !== 'contact' && (
                  <div className="w-full flex flex-col items-center">
                    <div className="w-full text-left mb-6">
                      <h2 className={`text-3xl font-bold tracking-tight transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-100' : 'text-slate-800'}`}>{activeMessage?.title}</h2>
                    </div>
                    
                    <div className={`w-full h-[22rem] rounded-[2rem] border flex flex-col items-center justify-center shadow-sm mb-8 transition-colors duration-500 ${
                      theme === 'dark' ? 'bg-zinc-900/40 border-zinc-800 text-zinc-400' : 'bg-slate-50/50 border-slate-200 text-slate-500'
                    }`}>
                       <Code2 className="w-8 h-8 mb-2 opacity-50" />
                       <span>[ Dynamic &lt;{activeMessage?.type} /&gt; renders here ]</span>
                    </div>
                  </div>
                )
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div 
        className="fixed bottom-6 left-1/2 -translate-x-1/2 w-full max-w-2xl px-4 flex flex-col items-center z-30"
      >
        {answerCount > 1 && (
          <div className="flex items-center gap-2 mb-3 text-[13px] font-semibold">
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.max(1, i - 2))}
              disabled={isTyping || activeIndex <= 1}
              aria-label="Previous answer"
              className={`flex items-center gap-1 backdrop-blur-md border shadow-sm px-3 py-2 rounded-full transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                theme === 'dark'
                  ? 'bg-zinc-900/40 border-zinc-800/60 hover:bg-zinc-800/60 text-zinc-300'
                  : 'bg-white/40 border-white/60 hover:bg-white/60 text-slate-700'
              }`}
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </button>
            <span aria-live="polite" className={theme === 'dark' ? 'text-zinc-400' : 'text-slate-500'}>
              Answer {activeAnswer} of {answerCount}
            </span>
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.min(history.length - 1, i + 2))}
              disabled={isTyping || activeIndex >= history.length - 1}
              aria-label="Next answer"
              className={`flex items-center gap-1 backdrop-blur-md border shadow-sm px-3 py-2 rounded-full transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                theme === 'dark'
                  ? 'bg-zinc-900/40 border-zinc-800/60 hover:bg-zinc-800/60 text-zinc-300'
                  : 'bg-white/40 border-white/60 hover:bg-white/60 text-slate-700'
              }`}
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* While an answer is in flight the query guard drops new
            submits, so the input, send button and quick prompts below
            are disabled until it lands — otherwise a typed follow-up
            was cleared and silently lost. */}
        <MagnifyingContainer>
          <MagnifyingItem><ChatPrompt icon={<User className="w-3.5 h-3.5 text-teal-600" />} label="Me" onClick={() => onQuery("Tell me about yourself.", 'me')} theme={theme} disabled={isTyping} /></MagnifyingItem>
          <MagnifyingItem><ChatPrompt icon={<Briefcase className="w-3.5 h-3.5 text-emerald-600" />} label="Projects" onClick={() => onQuery("Show me your projects.", 'projects')} theme={theme} disabled={isTyping} /></MagnifyingItem>
          <MagnifyingItem><ChatPrompt icon={<FileText className="w-3.5 h-3.5 text-violet-600" />} label="Experience" onClick={() => onQuery("Tell me about your work experience.", 'resume')} theme={theme} disabled={isTyping} /></MagnifyingItem>
          <MagnifyingItem><ChatPrompt icon={<Code2 className="w-3.5 h-3.5 text-indigo-600" />} label="Skills" onClick={() => onQuery("What are your skills?", 'skills')} theme={theme} disabled={isTyping} /></MagnifyingItem>
          <MagnifyingItem><ChatPrompt icon={<UserPlus className="w-3.5 h-3.5 text-amber-600" />} label="Contact" onClick={() => onQuery("How can I contact you?", 'general')} theme={theme} disabled={isTyping} /></MagnifyingItem>
        </MagnifyingContainer>

        <div className="w-full relative px-2">
          <input 
            type="text" 
            aria-label="Ask the AI assistant a question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
            placeholder={dynamicPlaceholder} 
            disabled={isTyping}
            maxLength={MAX_QUERY_LENGTH}
            className={`w-full shadow-[0_8px_32px_rgba(0,0,0,0.06)] border rounded-full py-4 pl-6 pr-14 text-[15px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 transition-all placeholder-zinc-400 disabled:opacity-60 disabled:cursor-not-allowed ${
              theme === 'dark' 
                ? 'bg-zinc-900/60 border-zinc-800/80 text-zinc-100' 
                : 'bg-white border-slate-200/60 text-slate-800'
            }`}
          />
          <button 
            onClick={handleSubmit}
            aria-label="Send message"
            disabled={isTyping}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 bg-blue-600 hover:bg-blue-700 text-white rounded-full flex items-center justify-center transition-all shadow-md shadow-blue-500/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function ChatPrompt({ icon, label, onClick, theme, disabled }: { icon: React.ReactNode, label: string, onClick: () => void, theme?: string, disabled?: boolean }) {
  return (
    <button 
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-1.5 backdrop-blur-md border shadow-sm px-4 py-2.5 rounded-full transition-colors text-[13px] font-semibold h-full whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-default ${
        theme === 'dark' 
          ? 'bg-zinc-900/40 border-zinc-800/60 hover:bg-zinc-800/60 text-zinc-300' 
          : 'bg-white/40 border-white/60 hover:bg-white/60 text-slate-700'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function MagnifyingContainer({ children }: { children: React.ReactNode }) {
  const mouseX = useMotionValue(Infinity);
  return (
    <motion.div 
      onMouseMove={(e) => mouseX.set(e.pageX)}
      onMouseLeave={() => mouseX.set(Infinity)}
      className="flex overflow-x-auto md:overflow-x-visible flex-nowrap md:flex-wrap justify-start md:justify-center gap-2 mb-4 h-[46px] md:h-[38px] items-center md:items-end pointer-events-auto w-full max-w-full px-4 md:px-0 no-scrollbar"
    >
      {React.Children.map(children, (child) => 
        React.isValidElement(child) ? React.cloneElement(child as React.ReactElement<{ mouseX?: MotionValue<number> }>, { mouseX }) : child
      )}
    </motion.div>
  );
}

function MagnifyingItem({ children, mouseX }: { children: React.ReactNode, mouseX?: MotionValue<number> }) {
  const ref = useRef<HTMLDivElement>(null);
  
  const fallbackMouseX = useMotionValue(Infinity);
  const distance = useTransform(mouseX || fallbackMouseX, (val) => {
    const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
    return val - bounds.x - bounds.width / 2;
  });

  const scaleTarget = useTransform(distance, [-150, 0, 150], [1, 1.35, 1]);
  const scale = useSpring(scaleTarget, { stiffness: 400, damping: 25 });
  
  const marginTarget = useTransform(distance, [-150, 0, 150], [0, 10, 0]);
  const margin = useSpring(marginTarget, { stiffness: 400, damping: 25 });
  
  const zIndex = useTransform(distance, [-150, 0, 150], [0, 50, 0]);

  return (
    <motion.div 
      ref={ref} 
      style={{ scale, marginLeft: margin, marginRight: margin, zIndex }} 
      className="origin-bottom h-full relative"
    >
      {children}
    </motion.div>
  );
}

// Trap Tab focus inside an open dialog: both modals set aria-modal="true"
// but focus used to escape to the page behind them. Attach the returned
// ref to the dialog element; Tab wraps from last to first (and back with
// Shift+Tab), and focus moves to the dialog's first control on open so
// the trap is active from the start. The Portfolio lightbox already
// traps focus this way. On close, focus returns to the element that
// opened the dialog (the info button, a project card): without that,
// the focused control unmounts with the modal and keyboard users are
// dropped back at the top of the page, losing their place.
function useFocusTrap(active: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const previouslyFocused = document.activeElement;
    const selector = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const focusables = () => Array.from(el.querySelectorAll<HTMLElement>(selector));
    const first = focusables()[0];
    if (first) first.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault();
        firstItem.focus();
      }
    };
    el.addEventListener('keydown', onKeyDown);
    return () => {
      el.removeEventListener('keydown', onKeyDown);
      // The opener may itself have unmounted while the dialog was
      // open (e.g. the view changed underneath it); only restore
      // focus to an element still in the document.
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [active]);
  return ref;
}

function InfoModal({ isOpen, onClose, onContactClick, theme }: { isOpen: boolean, onClose: () => void, onContactClick: () => void, theme?: string }) {
  const dialogRef = useFocusTrap(isOpen);
  // Let keyboard users dismiss the dialog with Escape, like the backdrop click does for mouse users.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/20 backdrop-blur-sm"
          />
          <motion.div 
            ref={dialogRef}
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: "spring", duration: 0.5 }}
            role="dialog"
            aria-modal="true"
            aria-label="About this portfolio"
            className={`relative w-full max-w-2xl rounded-[2rem] shadow-2xl p-8 md:p-12 overflow-hidden transition-colors duration-500 ${
              theme === 'dark' ? 'bg-zinc-950 text-zinc-100 border border-zinc-800/80' : 'bg-white text-slate-800'
            }`}
          >
            <div className="flex justify-between items-center mb-8">
              <h2 className={`text-3xl font-bold tracking-tight transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-50' : 'text-slate-900'}`}>Welcome to AI Portfolio</h2>
              <button 
                onClick={onClose}
                aria-label="Close dialog"
                className={`p-2 rounded-full transition-colors cursor-pointer ${
                  theme === 'dark' ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className={`space-y-6 text-lg leading-relaxed transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-300' : 'text-slate-600'}`}>
              <div>
                <h3 className={`text-xl font-bold mb-2 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'}`}>What's this?</h3>
                <p>
                  I'm so excited to present my <strong>brand new AI Portfolio.</strong><br/>
                  Whether you're a recruiter, a friend, family member, or just curious, feel free to ask anything you want!
                </p>
              </div>
              <div>
                <h3 className={`text-xl font-bold mb-2 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'}`}>Why?</h3>
                <p>
                  Traditional portfolios can be limiting.<br/>
                  They can't adapt to every visitor's specific needs.<br/>
                  My portfolio becomes <strong>exactly what you're interested in knowing about me and my work.</strong>
                </p>
              </div>
            </div>
            
            <div className="mt-10 flex flex-col items-center">
              <button 
                onClick={onClose}
                className={`px-8 py-3.5 rounded-full font-medium hover:scale-105 transition-all mb-6 shadow-md cursor-pointer ${
                  theme === 'dark' ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                }`}
              >
                Start Chatting
              </button>
              <p className="text-sm text-slate-500">
                If you love it, please share it! Feedback is always welcome. <button onClick={onContactClick} className="text-blue-500 hover:underline cursor-pointer border-0 bg-transparent p-0 font-medium inline">Contact me.</button>
              </p>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function MeProfile({ theme }: { theme?: string }) {
  return (
    <div className="w-full flex flex-col md:flex-row items-center md:items-start gap-8 mb-8">
      {/* Photo */}
      <div className={`w-48 h-48 md:w-56 md:h-56 shrink-0 rounded-[2rem] overflow-hidden shadow-sm border transition-colors duration-500 ${
        theme === 'dark' ? 'bg-zinc-900 border-zinc-800' : 'bg-slate-100 border-slate-200/60'
      }`}>
         <ProfileImage className="w-full h-full object-cover" />
      </div>
      
      {/* Details */}
      <div className="flex-1 flex flex-col text-left">
        <h1 className={`text-4xl font-bold mb-2 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'}`}>Noorullah Zamindar</h1>
        <p className={`mb-4 font-medium transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-400' : 'text-slate-500'}`}>AI Engineer & Data Scientist <span className="mx-2">-</span> Kabul, Afghanistan</p>
        
        <p className={`leading-relaxed mb-6 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-300' : 'text-slate-700'}`}>
          I am an AI Engineer and Data Scientist with experience in machine learning, data analytics, Python development, AI automation, and intelligent system development. I build practical AI solutions such as predictive models, AI agents, automation workflows, dashboards, NLP tools, and web-based AI applications.
        </p>

        <div className="flex flex-wrap gap-2">
          <span className="bg-blue-600 text-white px-4 py-1.5 rounded-full text-[13px] font-normal shadow-sm">Machine Learning</span>
          <span className="bg-blue-600 text-white px-4 py-1.5 rounded-full text-[13px] font-normal shadow-sm">Python</span>
          <span className="bg-blue-600 text-white px-4 py-1.5 rounded-full text-[13px] font-normal shadow-sm">AI Automation</span>
        </div>
      </div>
    </div>
  );
}

function ProjectsCarousel({ onSelectProject, theme }: { onSelectProject: (p: Project) => void, theme?: string }) {
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const scrollTo = direction === 'left' ? scrollLeft - clientWidth * 0.8 : scrollLeft + clientWidth * 0.8;
      scrollRef.current.scrollTo({ left: scrollTo, behavior: 'smooth' });
    }
  };

  return (
    <div className="w-full flex flex-col items-center mb-10 relative">
      <div className="w-full text-left mb-6">
        <h2 className={`text-3xl font-bold tracking-tight transition-colors duration-500 ${theme === 'dark' ? 'text-slate-100' : 'text-slate-800'}`}>My Projects</h2>
      </div>
      
      {/* Carousel Container */}
      <div 
        ref={scrollRef}
        className="w-full flex gap-4 overflow-x-auto snap-x snap-mandatory scrollbar-hide no-scrollbar pt-4 pb-6 -mx-4 px-4 sm:mx-0 sm:px-0"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {projectsData.map((project) => (
          <div 
            key={project.id}
            // Cards open the project modal, so they must be keyboard-operable:
            // a plain div with onClick is invisible to keyboard users.
            role="button"
            tabIndex={0}
            aria-label={`View details for ${project.title}`}
            onClick={() => onSelectProject(project)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectProject(project);
              }
            }}
            className="shrink-0 w-72 h-96 bg-slate-900 rounded-[2.5rem] p-8 flex flex-col relative overflow-hidden cursor-pointer group snap-center shadow-lg transition-all duration-300 hover:shadow-2xl hover:-translate-y-2 hover:ring-2 hover:ring-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            style={{ isolation: 'isolate' }}
          >
            {/* Background Image with Overlay */}
            <div className="absolute inset-0 z-0">
              <ProjectImage src={project.thumbnail} fallbackSrc={project.fallbackThumbnail} alt={project.title} className="w-full h-full object-cover opacity-50 group-hover:opacity-70 group-hover:scale-110 transition-all duration-700 ease-out" />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/60 to-transparent" />
            </div>

            {/* Hover "open" indicator */}
            <div className="absolute top-6 right-6 z-10 w-9 h-9 rounded-full bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
              <ArrowUpRight className="w-4 h-4 text-white" />
            </div>

            {/* Content */}
            <div className="relative z-10 flex flex-col h-full">
              <p className="text-white/80 text-sm font-medium mb-1 tracking-wide">{project.category}</p>
              <h3 className="text-white text-3xl font-bold tracking-tight">{project.title}</h3>
              {/* Tech badges */}
              <div className="mt-auto flex flex-wrap gap-1.5 pt-4">
                {project.technologies.slice(0, 3).map((tech) => (
                  <span
                    key={tech}
                    className="px-2.5 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-white/90 text-[11px] font-medium"
                  >
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Navigation Arrows */}
      <div className="flex w-full items-center justify-end gap-3 mt-2 pr-4 sm:pr-0">
        <button 
          onClick={() => scroll('left')} 
          aria-label="Scroll projects left" 
          className={`w-10 h-10 flex items-center justify-center rounded-full border transition-colors shadow-sm cursor-pointer ${
            theme === 'dark'
              ? 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-100 border-slate-800/80'
              : 'bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 border-transparent'
          }`}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button 
          onClick={() => scroll('right')} 
          aria-label="Scroll projects right" 
          className={`w-10 h-10 flex items-center justify-center rounded-full border transition-colors shadow-sm cursor-pointer ${
            theme === 'dark'
              ? 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-100 border-slate-800/80'
              : 'bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 border-transparent'
          }`}
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

function ProjectModal({ project, onClose, theme }: { project: Project | null, onClose: () => void, theme?: string }) {
  const dialogRef = useFocusTrap(!!project);
  // Same Escape-to-close behavior as the info modal.
  useEffect(() => {
    if (!project) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project, onClose]);

  if (!project) return null;

  return (
    <AnimatePresence>
      {project && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center p-4 sm:p-6 md:p-8 pt-28 md:pt-32">
          {/* Backdrop */}
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          
          {/* Modal Content */}
          <motion.div 
            ref={dialogRef}
            initial={{ opacity: 0, y: 40, scale: 0.95 }} 
            animate={{ opacity: 1, y: 0, scale: 1 }} 
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            role="dialog"
            aria-modal="true"
            aria-label={`Project details: ${project.title}`}
            className={`relative w-full max-w-3xl max-h-[calc(100vh-8rem)] md:max-h-[calc(100vh-10rem)] rounded-[2rem] shadow-2xl overflow-y-auto transition-colors duration-500 ${
              theme === 'dark' ? 'bg-zinc-950 text-zinc-100 border border-zinc-800/80' : 'bg-white text-slate-800'
            }`}
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {/* Close Button */}
            <button 
              onClick={onClose}
              aria-label="Close project details"
              className={`absolute top-6 right-6 w-8 h-8 flex items-center justify-center rounded-full transition-colors z-20 cursor-pointer ${
                theme === 'dark' ? 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400' : 'bg-slate-100 hover:bg-slate-200 text-slate-500'
              }`}
            >
              <X className="w-5 h-5" />
            </button>

            <div className="p-8 md:p-12">
              <p className={`text-sm font-medium mb-2 ${theme === 'dark' ? 'text-zinc-400' : 'text-slate-500'}`}>{project.category}</p>
              <h2 className={`text-4xl md:text-5xl font-bold tracking-tight mb-10 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-50' : 'text-slate-900'}`}>{project.title}</h2>
              
              {/* Description */}
              <div className={`rounded-2xl p-6 md:p-8 mb-10 border transition-colors duration-500 ${
                theme === 'dark' ? 'bg-zinc-900/60 border-zinc-800/70' : 'bg-slate-50 border-slate-100'
              }`}>
                <p className={`leading-relaxed text-[17px] mb-8 transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-300' : 'text-slate-700'}`}>
                  {project.description}
                </p>
                
                {/* Technologies */}
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">Technologies</p>
                  <div className="flex flex-wrap gap-2">
                    {project.technologies.map(tech => (
                      <span 
                        key={tech} 
                        className={`px-3 py-1.5 border rounded-md text-sm font-medium shadow-sm transition-colors duration-500 ${
                          theme === 'dark' ? 'bg-zinc-950 border-zinc-800 text-zinc-300' : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Links */}
              <div className="mb-10">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                  Links
                </p>
                <div className="flex flex-col gap-2">
                  {project.links.map(link => (
                    <a 
                      key={link.label} 
                      href={link.url} 
                      target="_blank" 
                      rel="noreferrer" 
                      className={`flex items-center justify-between p-4 rounded-xl transition-colors group font-medium border ${
                        theme === 'dark' 
                          ? 'bg-zinc-900/60 hover:bg-zinc-900 border-zinc-800 text-zinc-200' 
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-100 text-slate-800'
                      }`}
                    >
                      {link.label}
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-colors" />
                    </a>
                  ))}
                </div>
              </div>

              {/* Screenshots */}
              <div className="w-full flex flex-col gap-6">
                {project.screenshots.map((img, i) => (
                  <ProjectImage 
                    key={i} 
                    src={img} 
                    fallbackSrc={project.fallbackScreenshots?.[i]} 
                    alt={`${project.title} screenshot ${i+1}`} 
                    className={`w-full rounded-2xl shadow-sm border object-cover ${
                      theme === 'dark' ? 'border-zinc-800' : 'border-slate-100'
                    }`} 
                  />
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function SkillsExpertise({ onSelectSkill, theme }: { onSelectSkill?: (skill: string) => void, theme?: string }) {
  return (
    <div className="w-full flex flex-col items-start mb-12 relative z-10 pt-2">
      <div className="w-full text-left mb-6">
        <h2 className={`text-3xl font-bold tracking-tight transition-colors duration-500 ${
          theme === 'dark' ? 'text-slate-100' : 'text-slate-800'
        }`}>Skills & Expertise</h2>
      </div>
      
      <div className="w-full flex flex-col gap-10">
        {skillsData.map((category) => (
          <div key={category.title} className="w-full flex flex-col items-start">
            <h3 className={`text-xl font-bold mb-4 flex items-center gap-2 transition-colors duration-500 ${
              theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'
            }`}>
              <span className="text-slate-500 font-mono tracking-tighter">{'</>'}</span> {category.title}
            </h3>
            
            <div className="flex flex-wrap gap-2.5">
              {category.skills.map((skill, sIdx) => (
                <motion.button
                  key={skill}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ scale: 1.05, backgroundColor: theme === 'dark' ? '#27272A' : '#000000' }}
                  whileTap={{ scale: 0.95 }}
                  transition={{ delay: sIdx * 0.05 }}
                  onClick={() => onSelectSkill?.(skill)}
                  className={`px-4 py-2 rounded-full text-[13px] font-medium tracking-wide transition-all cursor-pointer shadow-sm border-0 outline-none ${
                    theme === 'dark' ? 'bg-zinc-900 text-zinc-200' : 'bg-[#1A1A1A] text-white'
                  }`}
                >
                  {skill}
                </motion.button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ContactCard({ theme }: { theme?: string }) {
  const socials = [
    { name: 'LinkedIn', url: 'https://www.linkedin.com/in/noorullah-zamindar-4975a328a/' },
    { name: 'GitHub', url: 'https://github.com/NoorullahZamindar-007' },
    { name: 'Portfolio', url: 'https://noorullahzamindar-007.github.io/Portfolio/' }
  ];

  return (
    <div className={`w-full border rounded-3xl p-6 md:p-8 mb-6 shadow-sm flex flex-col items-stretch text-left transition-colors duration-500 ${
      theme === 'dark' ? 'bg-zinc-900/60 border-zinc-800/80 text-zinc-100' : 'bg-[#f8f9fa] border-slate-200/60 text-slate-800'
    }`}>
      <div className="flex justify-between items-center mb-4">
        <h2 className={`text-2xl md:text-3xl font-bold tracking-tight transition-colors duration-500 ${theme === 'dark' ? 'text-zinc-100' : 'text-slate-900'}`}>Contacts</h2>
        <span className="text-sm md:text-base text-slate-500 font-medium">@NoorullahZamindar-007</span>
      </div>
      
      <hr className={`mb-6 transition-colors duration-500 ${theme === 'dark' ? 'border-zinc-800/60' : 'border-slate-200/80'}`} />
      
      <a 
        href="mailto:noorullahzamindar9@gmail.com" 
        className="text-blue-500 hover:text-blue-600 font-normal text-lg md:text-xl mb-6 self-start transition-colors"
      >
        noorullahzamindar9@gmail.com
      </a>
      
      <div className="flex flex-wrap gap-2.5">
        {socials.map((social) => (
          <a
            key={social.name}
            href={social.url}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-sm font-normal tracking-wide transition-all shadow-sm active:scale-95 cursor-pointer"
          >
            {social.name}
          </a>
        ))}
      </div>
    </div>
  );
}
