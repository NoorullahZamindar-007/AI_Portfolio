export interface Project {
  id: string;
  category: string;
  title: string;
  thumbnail: string;
  fallbackThumbnail?: string;
  description: string;
  technologies: string[];
  links: { label: string; url: string }[];
  screenshots: string[];
  fallbackScreenshots?: string[];
}

const githubProfile = "https://github.com/NoorullahZamindar-007";
const portfolioUrl = "https://noorullahzamindar-007.github.io/Portfolio/";

export const projectsData: Project[] = [
  {
    id: "1",
    category: "Computer Vision",
    title: "Facial Emotion Recognition System",
    thumbnail: "https://images.unsplash.com/photo-1555949963-aa79dcee981c?q=80&w=900&auto=format&fit=crop",
    description: "An AI-based system that detects human facial emotions from images or video using computer vision and deep learning models.",
    technologies: ["Python", "OpenCV", "TensorFlow", "Keras", "Scikit-learn", "Flask"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "2",
    category: "AI Automation",
    title: "AI Email Auto-Responder Agent",
    thumbnail: "https://images.unsplash.com/photo-1596526131083-e8c633c948d2?q=80&w=900&auto=format&fit=crop",
    description: "An AI-powered email automation agent that reads incoming emails and generates intelligent replies using API integrations and automation workflows.",
    technologies: ["Python", "Gmail API", "LLM APIs", "Automation Workflows", "JSON"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "3",
    category: "Chatbots",
    title: "WhatsApp / Telegram Customer Support Bot",
    thumbnail: "https://images.unsplash.com/photo-1531746790731-6c087fecd65a?q=80&w=900&auto=format&fit=crop",
    description: "An automated customer support chatbot that understands user intent and responds to common questions instantly through messaging platforms.",
    technologies: ["Python", "Intent Detection", "Chatbot Logic", "API Integration", "Automation Tools"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "4",
    category: "Document AI",
    title: "AI Invoice & Document Extractor",
    thumbnail: "https://images.unsplash.com/photo-1450101499163-c8848c66ca85?q=80&w=900&auto=format&fit=crop",
    description: "A business document automation system that extracts important information from invoices and documents using OCR and machine learning.",
    technologies: ["Python", "OCR", "Machine Learning", "Data Extraction", "Automation"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "5",
    category: "Web Application",
    title: "Car Reservation Web Application",
    thumbnail: "https://images.unsplash.com/photo-1449965408869-eaa3f722e40d?q=80&w=900&auto=format&fit=crop",
    description: "An online car reservation web application for a USA-based client, including backend logic and frontend user interface.",
    technologies: ["Flask", "Flutter", "Python", "Database", "HTML", "CSS"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "6",
    category: "Generative AI",
    title: "AI Social Media Auto-Post Generator",
    thumbnail: "https://images.unsplash.com/photo-1611162616475-46b635cb6868?q=80&w=900&auto=format&fit=crop",
    description: "An AI-powered tool that generates and schedules social media posts automatically using generative AI and automation workflows.",
    technologies: ["AI Text Generation", "APIs", "Scheduling Workflows", "Automation Tools"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "7",
    category: "Desktop Analytics",
    title: "AI-Enhanced POS Desktop System",
    thumbnail: "https://images.unsplash.com/photo-1556742502-ec7c0e9f34b1?q=80&w=900&auto=format&fit=crop",
    description: "A POS desktop application with AI analytics for sales insights and predictive business reporting.",
    technologies: ["Python", "PyQt6", "SQLite", "Data Analytics", "Predictive Reporting"],
    links: [
      { label: "Portfolio", url: portfolioUrl },
      { label: "GitHub Profile", url: githubProfile }
    ],
    screenshots: []
  },
  {
    id: "8",
    category: "Computer Vision",
    title: "Traffic Sign Classification",
    // The demo's own sample signs are the honest thumbnails here:
    // they are the images the live demo classifies.
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/traffic-sign-demo/samples/stop.png",
    fallbackThumbnail: "https://noorullahzamindar-007.github.io/Portfolio/traffic-sign-demo/samples/speed-limit-30.png",
    description: "A CNN trained on the German Traffic Sign Recognition Benchmark (GTSRB, 39,209 images, 43 classes) that recognises traffic signs with 0.9719 validation accuracy — published on Hugging Face and running live in the browser with TensorFlow.js.",
    technologies: ["Python", "TensorFlow", "Keras", "CNN", "TensorFlow.js", "Hugging Face"],
    links: [
      { label: "Live Demo", url: "https://noorullahzamindar-007.github.io/Portfolio/traffic-sign-demo/" },
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/traffic-sign-classification" },
      { label: "GitHub Repo", url: "https://github.com/NoorullahZamindar-007/Traffic-Sign-Classification" }
    ],
    screenshots: []
  },
  {
    id: "9",
    category: "Language Model",
    title: "Noor Nano v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-nano.svg",
    description: "A ~10-million-parameter causal language model built from scratch on TinyStories (10,492,416 parameters) — the first project in his 90-day model program, trained and evaluated locally on his RTX 4060 and published on Hugging Face, with final validation loss 2.3894 and test loss 2.3431.",
    technologies: ["Python", "PyTorch", "TinyStories", "Causal LM", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-nano-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "10",
    category: "Language Model",
    title: "Noor Mini v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-mini.svg",
    description: "A ~25-million-parameter causal language model (8 layers, d_model 384) built from scratch on 300,000 TinyStories, 1 epoch — the second project in his 90-day model program, trained and evaluated locally on his RTX 4060 (3,967 steps) and published on Hugging Face on 25 November 2026, with final validation loss 1.9098 and test loss 1.8754.",
    technologies: ["Python", "PyTorch", "TinyStories", "Causal LM", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-mini-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "11",
    category: "Language Model",
    title: "Noor Wiki v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-wiki.svg",
    description: "A ~25-million-parameter decoder-only Transformer built from scratch on WikiText-2 (25,178,880 parameters) — the third project in his 90-day model program and the first trained on a dataset other than TinyStories, trained and evaluated locally on his RTX 5060 and published on Hugging Face, with final validation loss 6.1644 and test loss 6.1804.",
    technologies: ["Python", "PyTorch", "WikiText-2", "Transformer", "Decoder-Only", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-wiki-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "12",
    category: "Computer Vision",
    title: "Noor Vision v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-vision.svg",
    description: "A ~4.8-million-parameter Vision Transformer built from scratch on CIFAR-10 (4,771,082 parameters) — the fourth project in his 90-day model program and the first vision model, trained and evaluated locally on his own hardware over 50 epochs and published on Hugging Face on 29 November 2026, with best validation accuracy 0.7534 and test accuracy 0.7542.",
    technologies: ["Python", "PyTorch", "CIFAR-10", "Vision Transformer", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-vision-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "13",
    category: "Language Model",
    title: "Noor Medium v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-medium.svg",
    description: "A ~50-million-parameter decoder-only Transformer built from scratch on 300,000 TinyStories (50,353,152 parameters) — the fifth project in his 90-day model program, trained and evaluated locally on his RTX 5060 and published on Hugging Face on 7 December 2026, with final validation loss 1.8202 and evaluation loss 1.8115, beating Noor Mini v1.0 on the same data.",
    technologies: ["Python", "PyTorch", "TinyStories", "Transformer", "Decoder-Only", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-medium-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "14",
    category: "Arithmetic Model",
    title: "Noor Math Tiny v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-math-tiny.svg",
    description: "A small arithmetic model built from scratch as part of his 90-day model program — published on Hugging Face on 11 December 2026, with test exact-match 0.88975 overall (addition 0.999, subtraction 0.998, multiplication 0.646, division 0.916).",
    technologies: ["Arithmetic", "From Scratch", "Small Model", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-math-tiny-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  // The four models published 19-21 December 2026 had chat answers
  // and knowledge-base entries but no carousel card, so "show me
  // your projects" stopped at Noor Math Tiny. Their thumbnails
  // follow the same Portfolio-site SVG pattern as the cards above;
  // until an SVG exists there, ProjectImage shows its initials
  // placeholder instead of a broken image.
  {
    id: "15",
    category: "Computer Vision",
    title: "Noor Fashion Vision v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-fashion-vision.svg",
    description: "A residual CNN built from scratch on Fashion-MNIST (870,122 parameters) as part of his 90-day model program — published on Hugging Face on 19 December 2026, with test accuracy 0.9469 and macro-F1 0.9467.",
    technologies: ["Python", "PyTorch", "Fashion-MNIST", "Residual CNN", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-fashion-vision-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "16",
    category: "Computer Vision",
    title: "Noor Digit Vision v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-digit-vision.svg",
    description: "A residual CNN built from scratch on MNIST (323,890 parameters) as part of his 90-day model program — published on Hugging Face on 19 December 2026, with test accuracy 0.9963 and macro-F1 0.9962.",
    technologies: ["Python", "PyTorch", "MNIST", "Residual CNN", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-digit-vision-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "17",
    category: "Code Model",
    title: "Noor Code Tiny v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-code-tiny.svg",
    description: "A character-level Transformer built from scratch on the Python standard library (14,469,120 parameters) as part of his 90-day model program — published on Hugging Face on 20 December 2026, with validation loss 0.7323 (perplexity 2.0798).",
    technologies: ["Python", "PyTorch", "Transformer", "Character-Level", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-code-tiny-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  {
    id: "18",
    category: "NLP Model",
    title: "Noor Emotion Tiny v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-emotion-tiny.svg",
    description: "A Transformer encoder built from scratch on GoEmotions with 7 labels (6,249,735 parameters) as part of his 90-day model program — published on Hugging Face on 21 December 2026, with test accuracy 0.6512 and macro-F1 0.5972.",
    technologies: ["Python", "PyTorch", "GoEmotions", "Transformer Encoder", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-emotion-tiny-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  // Noor News Small v1.0 (published 24 December 2026) got chat
  // answers and a knowledge-base entry on 25 December but no
  // carousel card, so "show me your projects" still stopped at
  // Noor Emotion Tiny. Its thumbnail is the Portfolio-site SVG
  // published alongside the model, same pattern as the cards above.
  {
    id: "19",
    category: "NLP Model",
    title: "Noor News Small v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-news-small.svg",
    description: "A small news-classification model built from scratch on HuffPost news with 42 categories (27,988,394 parameters) as part of his 90-day model program — published on Hugging Face on 24 December 2026, with test accuracy 0.6255 and macro-F1 0.5200.",
    technologies: ["HuffPost", "News Classification", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-news-small-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  // Noor Sentiment Small v1.0 (published 26 December 2026) had no
  // carousel card, so "show me your projects" still stopped at
  // Noor News Small. Its thumbnail follows the same Portfolio-site
  // SVG pattern as the cards above; until an SVG exists there,
  // ProjectImage shows its initials placeholder instead of a
  // broken image.
  {
    id: "20",
    category: "NLP Model",
    title: "Noor Sentiment Small v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-sentiment-small.svg",
    description: "A small sentiment-classification model built from scratch on Amazon Polarity (37,446,658 parameters) as part of his 90-day model program — published on Hugging Face on 26 December 2026, with test accuracy 0.913 and macro-F1 0.913.",
    technologies: ["Amazon Polarity", "Sentiment Classification", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-sentiment-small-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  // Noor Code Review Tiny v1.0 (published 28 December 2026) had no
  // carousel card, so "show me your projects" still stopped at
  // Noor Sentiment Small. Its thumbnail follows the same
  // Portfolio-site SVG pattern as the cards above; until an SVG
  // exists there, ProjectImage shows its initials placeholder
  // instead of a broken image. The 1.0 scores are on synthetic
  // data only, and the description says so.
  {
    id: "21",
    category: "Code Model",
    title: "Noor Code Review Tiny v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-code-review-tiny.svg",
    description: "A small code-review model built from scratch on original synthetic CC0 data (2,598,150 parameters) as part of his 90-day model program — published on Hugging Face on 28 December 2026, with test accuracy 1.0 and macro-F1 1.0 on that synthetic data only, not a production result.",
    technologies: ["Code Review", "Synthetic CC0 Data", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-code-review-tiny-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  // Noor Code Review Small v1.0 (published 29 December 2026) is
  // the newest model; without a card the carousel still stopped
  // at Tiny. Same Portfolio-site SVG thumbnail pattern as above.
  {
    id: "22",
    category: "Code Model",
    title: "Noor Code Review Small v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-code-review-small.svg",
    description: "A small code-review model built from scratch (17,088,774 parameters) as part of his 90-day model program — published on Hugging Face on 29 December 2026, with test accuracy 0.5679 and macro-F1 0.4649.",
    technologies: ["Code Review", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-code-review-small-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  },
  // Noor Code Review Medium v1.0 (published 31 December 2026) is
  // the newest model; without a card the carousel still stopped
  // at Small. Same Portfolio-site SVG thumbnail pattern as above;
  // until an SVG exists there, ProjectImage shows its initials
  // placeholder instead of a broken image.
  {
    id: "23",
    category: "Code Model",
    title: "Noor Code Review Medium v1.0",
    thumbnail: "https://noorullahzamindar-007.github.io/Portfolio/images/projects/noor-code-review-medium.svg",
    description: "A code-review model built from scratch (38,067,204 parameters) as part of his 90-day model program — published on Hugging Face on 31 December 2026, classifying code into 4 classes (clean, defect, security, readability) with calibrated test macro-F1 0.6554 on silver (weak) labels.",
    technologies: ["Code Review", "From Scratch", "Hugging Face"],
    links: [
      { label: "Hugging Face Model", url: "https://huggingface.co/Noor-Khan/noor-code-review-medium-v1.0" },
      { label: "Portfolio", url: portfolioUrl }
    ],
    screenshots: []
  }
];
