export const plans = [
  { tier: "free", name: "Free", monthly: 0, annual: 0, blurb: "Try the workflow.", features: ["30 AI credits / month", "5 exports / month", "Basic templates", "720p exports"] },
  { tier: "starter", name: "Starter", monthly: 19, annual: 182, blurb: "For regular creators.", features: ["300 AI credits / month", "40 exports / month", "Standard 1080p exports", "All templates"] },
  { tier: "pro", name: "Pro", monthly: 49, annual: 470, blurb: "For serious channels.", popular: true, features: ["1,200 AI credits / month", "200 exports / month", "Advanced timeline tools", "Premium voices", "High-quality exports"] },
  { tier: "business", name: "Business", monthly: 129, annual: 1238, blurb: "For teams and agencies.", features: ["5,000 AI credits / month", "Unlimited exports", "Team features", "Priority processing", "Advanced project management"] },
] as const;

export const faqs = [
  { q: "How does the Auto Clipper choose clips?", a: "It transcribes your video, then an AI model scores segments for strong hooks, self-contained ideas and engagement. You choose how many clips and how long, and can regenerate or edit any result." },
  { q: "What can I upload or import?", a: "Upload your own video files, or import from URLs for content you own or have permission to use. ClipForge does not bypass platform restrictions or access private content." },
  { q: "What are AI credits?", a: "Credits pay for AI work such as transcription, clip analysis, voiceovers and image generation. Your plan includes a monthly allowance and you can track every transaction in Billing." },
  { q: "Can I use my own voice?", a: "Custom voices are supported only through providers that authorize them, and only with the voice owner's consent, which you confirm when adding one." },
  { q: "Do I own the videos I create?", a: "You keep the rights to your source content and your outputs, subject to any licenses on stock footage or voices you choose. See the Terms of Service for details." },
  { q: "Can I cancel any time?", a: "Yes. Manage or cancel your subscription from Billing. You keep access until the end of the paid period." },
];

export const features = [
  { title: "AI Auto Clipper", body: "Turn a long recording into ranked short clips with hooks, captions and automatic reframing." },
  { title: "Word-by-word captions", body: "Accurate transcription with animated caption styles, keyword highlights and a timing editor." },
  { title: "Timeline editor", body: "Multi-track editing in the browser: trim, split, text, audio levels and transitions." },
  { title: "Story & quiz videos", body: "Text, Reddit and Instagram story formats plus guess-the-answer quiz videos with narration." },
  { title: "Split-screen", body: "Pair two sources in vertical layouts with positioning controls and captions." },
  { title: "AI voiceover & images", body: "Generate narration with licensed voices and create images from prompts." },
];
