export interface IconCatalogEntry {
  emoji: string;
  label: string;
  keywords: readonly string[];
  emoticons?: readonly string[];
}

export const ICON_CATALOG: readonly IconCatalogEntry[] = [
  // Core page & workspace defaults (kept first for instant access)
  { emoji: "📄", label: "Page", keywords: ["page", "doc", "document", "file", "paper", "note"] },
  { emoji: "📝", label: "Memo", keywords: ["memo", "write", "notes", "draft", "edit", "todo"] },
  { emoji: "📘", label: "Blue book", keywords: ["book", "guide", "manual", "docs", "read", "study"] },
  { emoji: "📚", label: "Books", keywords: ["books", "library", "reading", "course", "knowledge", "wiki"] },
  { emoji: "💡", label: "Light bulb", keywords: ["idea", "light", "tip", "brainstorm", "insight", "think"] },
  { emoji: "🚀", label: "Rocket", keywords: ["rocket", "launch", "ship", "fast", "startup", "deploy", "space"] },
  { emoji: "🎯", label: "Target", keywords: ["target", "goal", "focus", "aim", "okr", "objective"] },
  { emoji: "✅", label: "Check mark button", keywords: ["check", "done", "complete", "todo", "yes", "ok", "verified"] },
  { emoji: "🔥", label: "Fire", keywords: ["fire", "hot", "trending", "streak", "urgent", "lit"] },
  { emoji: "⚡", label: "Lightning", keywords: ["lightning", "fast", "energy", "power", "quick", "zap", "flash"] },
  { emoji: "🧭", label: "Compass", keywords: ["compass", "explore", "direction", "navigate", "roadmap", "guide"] },
  { emoji: "📌", label: "Pushpin", keywords: ["pin", "pinned", "important", "sticky", "bookmark"] },
  { emoji: "🗂️", label: "Card index dividers", keywords: ["folder", "organize", "index", "tabs", "archive", "database"] },
  { emoji: "📊", label: "Bar chart", keywords: ["chart", "analytics", "metrics", "data", "stats", "report", "kpi"] },
  { emoji: "🛠️", label: "Hammer and wrench", keywords: ["tools", "build", "fix", "dev", "settings", "engineering", "repair"] },
  { emoji: "🧪", label: "Test tube", keywords: ["test", "experiment", "lab", "science", "qa", "beta"] },
  { emoji: "🎨", label: "Artist palette", keywords: ["art", "design", "color", "creative", "ui", "paint", "theme"] },
  { emoji: "🧩", label: "Puzzle piece", keywords: ["puzzle", "plugin", "module", "integration", "component", "piece"] },
  { emoji: "🌱", label: "Seedling", keywords: ["seed", "plant", "grow", "growth", "new", "nature", "green"] },
  { emoji: "⭐", label: "Star", keywords: ["star", "favorite", "top", "best", "rating", "highlight"] },
  { emoji: "🔒", label: "Locked", keywords: ["lock", "private", "security", "secret", "auth", "safe"] },
  { emoji: "💬", label: "Speech balloon", keywords: ["chat", "comment", "message", "talk", "discuss", "feedback"] },
  { emoji: "📅", label: "Calendar", keywords: ["calendar", "date", "schedule", "event", "meeting", "plan"] },
  { emoji: "🏠", label: "House", keywords: ["home", "house", "personal", "living", "rent"] },
  { emoji: "📻", label: "Radio", keywords: ["radio", "audio", "broadcast", "podcast", "media"] },
  { emoji: "💰", label: "Money bag", keywords: ["money", "finance", "budget", "cash", "wealth", "bank", "savings"] },
  { emoji: "🛡️", label: "Shield", keywords: ["shield", "protect", "security", "guard", "defense", "safety"] },
  { emoji: "💵", label: "Dollar banknote", keywords: ["dollar", "usd", "cash", "pay", "salary", "income", "bill"] },
  { emoji: "💱", label: "Currency exchange", keywords: ["currency", "exchange", "fx", "forex", "money", "convert"] },
  { emoji: "👤", label: "Bust in silhouette", keywords: ["user", "person", "profile", "account", "me", "contact"] },
  { emoji: "🧑🏾‍🌾", label: "Farmer", keywords: ["farmer", "farm", "agriculture", "person", "garden"] },
  { emoji: "🖥️", label: "Desktop computer", keywords: ["computer", "desktop", "screen", "monitor", "work", "tech", "mac"] },
  { emoji: "✔️", label: "Check mark", keywords: ["tick", "check", "yes", "done", "approve"] },
  { emoji: "🎬", label: "Clapper board", keywords: ["movie", "video", "film", "cinema", "media", "youtube"] },
  { emoji: "🌅", label: "Sunrise", keywords: ["sunrise", "morning", "sun", "horizon", "day"] },
  { emoji: "🌽", label: "Ear of corn", keywords: ["corn", "farm", "harvest", "food", "crop"] },
  { emoji: "🫘", label: "Beans", keywords: ["beans", "seed", "crop", "food", "coffee"] },
  { emoji: "🌲", label: "Evergreen tree", keywords: ["tree", "forest", "pine", "nature", "outdoors"] },
  { emoji: "🧘🏾‍♂️", label: "Person in lotus position", keywords: ["meditate", "calm", "zen", "health", "mindfulness", "wellness"] },
  { emoji: "💼", label: "Briefcase", keywords: ["work", "job", "business", "career", "office", "client"] },
  { emoji: "🏨", label: "Hotel", keywords: ["hotel", "building", "travel", "stay", "hospitality"] },

  // Smileys & Emoticons
  { emoji: "🙂", label: "Slightly smiling face", keywords: ["smile", "happy", "nice", "gentle", "ok"], emoticons: [":)", ":-)", "=)", "(:", "(:"] },
  { emoji: "😊", label: "Smiling face with smiling eyes", keywords: ["smile", "blush", "happy", "warm", "friendly"], emoticons: [":)", ":-)", "^_^", "^^"] },
  { emoji: "😀", label: "Grinning face", keywords: ["grin", "happy", "smile", "cheerful", "joy"], emoticons: [":D", ":-D", "=D"] },
  { emoji: "😄", label: "Grinning face with smiling eyes", keywords: ["happy", "laugh", "smile", "excited"], emoticons: [":D", ":-D", "XD", "xD"] },
  { emoji: "😁", label: "Beaming face", keywords: ["beam", "grin", "excited", "teeth", "yay"], emoticons: ["^^", "^_^", ":D"] },
  { emoji: "😂", label: "Face with tears of joy", keywords: ["lol", "laugh", "funny", "haha", "lmao", "rofl"], emoticons: [":'D", "XD", "xD"] },
  { emoji: "🤣", label: "Rolling on the floor laughing", keywords: ["rofl", "lol", "haha", "funny", "laugh"] },
  { emoji: "😉", label: "Winking face", keywords: ["wink", "playful", "hint", "flirt"], emoticons: [";)", ";-)"] },
  { emoji: "😍", label: "Smiling face with heart-eyes", keywords: ["love", "heart", "crush", "adore", "amazing"], emoticons: ["<3", "*_*"] },
  { emoji: "🥰", label: "Smiling face with hearts", keywords: ["love", "cute", "warm", "adore", "hearts"], emoticons: ["<3"] },
  { emoji: "😘", label: "Face blowing a kiss", keywords: ["kiss", "love", "muah", "thanks"], emoticons: [":*", ":-*"] },
  { emoji: "😛", label: "Face with tongue", keywords: ["tongue", "silly", "playful", "tease"], emoticons: [":P", ":-P", ":p", ":-p"] },
  { emoji: "😜", label: "Winking face with tongue", keywords: ["wink", "tongue", "crazy", "fun", "joke"], emoticons: [";P", ";-P", ";p"] },
  { emoji: "😎", label: "Smiling face with sunglasses", keywords: ["cool", "sunglasses", "chill", "awesome", "boss"], emoticons: ["B)", "B-)", "8)", "8-)"] },
  { emoji: "😇", label: "Smiling face with halo", keywords: ["angel", "innocent", "good", "pure", "halo"], emoticons: ["O:)", "O:-)", "0:)"] },
  { emoji: "🥳", label: "Partying face", keywords: ["party", "celebrate", "birthday", "congrats", "yay", "woot"] },
  { emoji: "🤩", label: "Star-struck", keywords: ["star", "wow", "excited", "amazed", "fan"] },
  { emoji: "🤔", label: "Thinking face", keywords: ["think", "thinking", "hmm", "wonder", "question", "idea"], emoticons: ["hmm"] },
  { emoji: "🤨", label: "Face with raised eyebrow", keywords: ["skeptical", "hmm", "doubt", "sus", "really"] },
  { emoji: "😐", label: "Neutral face", keywords: ["neutral", "meh", "blank", "poker", "okay"], emoticons: [":|", ":-|"] },
  { emoji: "😑", label: "Expressionless face", keywords: ["blank", "meh", "done", "tired"], emoticons: ["-_-", "-.-"] },
  { emoji: "😕", label: "Confused face", keywords: ["confused", "unsure", "meh", "hm", "awkward"], emoticons: [":/", ":-/", ":\\"] },
  { emoji: "😟", label: "Worried face", keywords: ["worried", "concerned", "nervous", "anxious"], emoticons: [":(", ":-("] },
  { emoji: "😔", label: "Pensive face", keywords: ["sad", "down", "pensive", "sorry", "disappointed"], emoticons: [":(", ":-("] },
  { emoji: "😢", label: "Crying face", keywords: ["cry", "sad", "tear", "upset", "miss"], emoticons: [":'(", ":'-(", ":(", "T_T"] },
  { emoji: "😭", label: "Loudly crying face", keywords: ["sob", "cry", "sad", "tears", "dramatic"], emoticons: ["T_T", ":'(", "TT", "QQ"] },
  { emoji: "😮", label: "Face with open mouth", keywords: ["wow", "surprised", "omg", "gasp", "shock"], emoticons: [":O", ":-O", ":o", ":-o"] },
  { emoji: "😲", label: "Astonished face", keywords: ["astonished", "shock", "omg", "whoa"], emoticons: [":O", "O_O", "o_o"] },
  { emoji: "🤯", label: "Exploding head", keywords: ["mindblown", "mind", "blown", "wow", "crazy"] },
  { emoji: "😴", label: "Sleeping face", keywords: ["sleep", "zzz", "tired", "nap", "bed", "night"], emoticons: ["zzz"] },
  { emoji: "😬", label: "Grimacing face", keywords: ["awkward", "yikes", "nervous", "cringe"] },
  { emoji: "😤", label: "Face with steam from nose", keywords: ["determined", "huff", "frustrated", "mad", "triumph"] },
  { emoji: "😡", label: "Pouting face", keywords: ["angry", "mad", "rage", "upset", "furious"], emoticons: [">:(", ">:-("] },
  { emoji: "😈", label: "Smiling face with horns", keywords: ["devil", "mischief", "evil", "naughty"], emoticons: ["}:)", ">:)"] },
  { emoji: "💀", label: "Skull", keywords: ["skull", "dead", "rip", "skeleton", "danger"] },
  { emoji: "🤖", label: "Robot", keywords: ["robot", "ai", "bot", "automation", "agent", "tech"] },
  { emoji: "👻", label: "Ghost", keywords: ["ghost", "boo", "spooky", "halloween"] },
  { emoji: "👽", label: "Alien", keywords: ["alien", "ufo", "space", "weird"] },

  // Hearts & Gestures
  { emoji: "❤️", label: "Red heart", keywords: ["heart", "love", "like", "favorite", "red"], emoticons: ["<3"] },
  { emoji: "🧡", label: "Orange heart", keywords: ["heart", "orange", "love"], emoticons: ["<3"] },
  { emoji: "💛", label: "Yellow heart", keywords: ["heart", "yellow", "love", "gold"], emoticons: ["<3"] },
  { emoji: "💚", label: "Green heart", keywords: ["heart", "green", "love", "eco"], emoticons: ["<3"] },
  { emoji: "💙", label: "Blue heart", keywords: ["heart", "blue", "love"], emoticons: ["<3"] },
  { emoji: "💜", label: "Purple heart", keywords: ["heart", "purple", "love"], emoticons: ["<3"] },
  { emoji: "💖", label: "Sparkling heart", keywords: ["heart", "sparkle", "love", "favorite"], emoticons: ["<3"] },
  { emoji: "💔", label: "Broken heart", keywords: ["broken", "heartbreak", "sad"], emoticons: ["</3"] },
  { emoji: "👍", label: "Thumbs up", keywords: ["thumbs", "up", "yes", "ok", "like", "approve", "good"], emoticons: ["+1", "(y)"] },
  { emoji: "👎", label: "Thumbs down", keywords: ["thumbs", "down", "no", "bad", "dislike"], emoticons: ["-1", "(n)"] },
  { emoji: "👏", label: "Clapping hands", keywords: ["clap", "bravo", "applause", "congrats", "yay"] },
  { emoji: "🙌", label: "Raising hands", keywords: ["praise", "celebrate", "hooray", "hands", "win"] },
  { emoji: "🤝", label: "Handshake", keywords: ["deal", "agree", "partner", "meeting", "contract", "trust"] },
  { emoji: "🙏", label: "Folded hands", keywords: ["please", "thanks", "thankyou", "pray", "hope", "grateful"] },
  { emoji: "💪", label: "Flexed biceps", keywords: ["strong", "muscle", "fitness", "gym", "workout", "power"] },
  { emoji: "✌️", label: "Victory hand", keywords: ["peace", "victory", "two", "chill"], emoticons: ["V"] },
  { emoji: "👋", label: "Waving hand", keywords: ["hello", "hi", "wave", "bye", "welcome", "intro"] },
  { emoji: "👀", label: "Eyes", keywords: ["eyes", "look", "review", "watch", "inspect", "see"] },
  { emoji: "🧠", label: "Brain", keywords: ["brain", "smart", "think", "memory", "learn", "knowledge", "ai"] },
  { emoji: "🤷", label: "Person shrugging", keywords: ["shrug", "dunno", "maybe", "whatever"], emoticons: ["¯\\_(ツ)_/¯"] },

  // Productivity, Code, Study & Work
  { emoji: "📖", label: "Open book", keywords: ["book", "read", "study", "manual", "journal"] },
  { emoji: "🗒️", label: "Spiral notepad", keywords: ["notepad", "notes", "scratchpad", "memo"] },
  { emoji: "📋", label: "Clipboard", keywords: ["clipboard", "list", "checklist", "tasks", "summary"] },
  { emoji: "📁", label: "File folder", keywords: ["folder", "files", "directory", "archive"] },
  { emoji: "📂", label: "Open file folder", keywords: ["folder", "open", "files", "docs"] },
  { emoji: "🗃️", label: "Card file box", keywords: ["database", "box", "records", "storage", "catalog"] },
  { emoji: "📈", label: "Chart increasing", keywords: ["growth", "up", "stocks", "profit", "chart", "trend"] },
  { emoji: "📉", label: "Chart decreasing", keywords: ["loss", "down", "decline", "chart", "expense"] },
  { emoji: "⏰", label: "Alarm clock", keywords: ["alarm", "clock", "time", "reminder", "deadline", "morning"] },
  { emoji: "⏳", label: "Hourglass not done", keywords: ["wait", "timer", "loading", "progress", "pending", "deadline"] },
  { emoji: "🔔", label: "Bell", keywords: ["bell", "alert", "notify", "notification", "reminder"] },
  { emoji: "🏷️", label: "Label", keywords: ["tag", "label", "price", "category", "badge"] },
  { emoji: "🏢", label: "Office building", keywords: ["office", "company", "enterprise", "hq", "work"] },
  { emoji: "💻", label: "Laptop", keywords: ["laptop", "code", "programming", "dev", "computer", "remote"] },
  { emoji: "⌨️", label: "Keyboard", keywords: ["keyboard", "type", "shortcut", "input", "code"] },
  { emoji: "📱", label: "Mobile phone", keywords: ["phone", "mobile", "app", "ios", "android", "call"] },
  { emoji: "📧", label: "E-mail", keywords: ["email", "mail", "inbox", "newsletter", "contact"] },
  { emoji: "📬", label: "Open mailbox", keywords: ["inbox", "mail", "post", "delivery"] },
  { emoji: "🔍", label: "Magnifying glass", keywords: ["search", "find", "lookup", "research", "inspect"] },
  { emoji: "🔑", label: "Key", keywords: ["key", "access", "password", "api", "secret", "unlock"] },
  { emoji: "⚙️", label: "Gear", keywords: ["gear", "settings", "config", "system", "options", "engine"] },
  { emoji: "🔧", label: "Wrench", keywords: ["wrench", "fix", "tool", "config", "maintain"] },
  { emoji: "🔬", label: "Microscope", keywords: ["science", "research", "biology", "analyze", "lab"] },
  { emoji: "🔭", label: "Telescope", keywords: ["vision", "future", "space", "explore", "strategy"] },
  { emoji: "🧬", label: "DNA", keywords: ["dna", "genetics", "bio", "science", "core"] },
  { emoji: "🌐", label: "Globe with meridians", keywords: ["web", "internet", "world", "global", "site", "url"] },
  { emoji: "🔗", label: "Link", keywords: ["link", "url", "chain", "connect", "reference"] },

  // Finance & Shopping
  { emoji: "💳", label: "Credit card", keywords: ["card", "credit", "debit", "pay", "payment", "bank"] },
  { emoji: "💸", label: "Money with wings", keywords: ["spend", "expense", "cash", "pay", "cost", "burn"] },
  { emoji: "🪙", label: "Coin", keywords: ["coin", "crypto", "btc", "token", "savings", "money"] },
  { emoji: "🏦", label: "Bank", keywords: ["bank", "finance", "vault", "savings", "institution"] },
  { emoji: "🧾", label: "Receipt", keywords: ["receipt", "invoice", "bill", "expense", "tax"] },
  { emoji: "🛒", label: "Shopping cart", keywords: ["shop", "cart", "buy", "groceries", "store", "order"] },
  { emoji: "💎", label: "Gem stone", keywords: ["gem", "diamond", "premium", "value", "ruby"] },
  { emoji: "🏆", label: "Trophy", keywords: ["trophy", "win", "award", "goal", "champion", "prize"] },

  // Status, Shapes & Creative
  { emoji: "✨", label: "Sparkles", keywords: ["sparkle", "magic", "ai", "new", "clean", "shine", "special"] },
  { emoji: "🌟", label: "Glowing star", keywords: ["star", "shine", "featured", "wow", "highlight"] },
  { emoji: "🌈", label: "Rainbow", keywords: ["rainbow", "pride", "color", "happy", "hope"] },
  { emoji: "☀️", label: "Sun", keywords: ["sun", "day", "bright", "summer", "weather", "light"] },
  { emoji: "🌙", label: "Crescent moon", keywords: ["moon", "night", "dark", "sleep", "evening"] },
  { emoji: "🎉", label: "Party popper", keywords: ["party", "confetti", "launch", "celebrate", "congrats"] },
  { emoji: "🎵", label: "Musical note", keywords: ["music", "song", "audio", "playlist", "sound"] },
  { emoji: "🎧", label: "Headphone", keywords: ["music", "listen", "podcast", "audio", "focus"] },
  { emoji: "📸", label: "Camera with flash", keywords: ["photo", "camera", "image", "picture", "snapshot"] },
  { emoji: "🎮", label: "Video game", keywords: ["game", "gaming", "play", "controller", "fun"] },
  { emoji: "✏️", label: "Pencil", keywords: ["pencil", "edit", "write", "draw", "sketch"] },
  { emoji: "❌", label: "Cross mark", keywords: ["cancel", "close", "no", "error", "wrong", "delete"] },
  { emoji: "⚠️", label: "Warning", keywords: ["warning", "caution", "alert", "risk", "important"] },
  { emoji: "❗", label: "Red exclamation mark", keywords: ["alert", "urgent", "important", "bang"] },
  { emoji: "❓", label: "Red question mark", keywords: ["question", "help", "faq", "unknown", "why"] },
  { emoji: "💯", label: "Hundred points", keywords: ["100", "perfect", "score", "keepit100"] },
  { emoji: "🔄", label: "Counterclockwise arrows", keywords: ["sync", "refresh", "repeat", "recurring", "cycle"] },
  { emoji: "🟢", label: "Green circle", keywords: ["green", "online", "active", "go", "ok", "status"] },
  { emoji: "🔵", label: "Blue circle", keywords: ["blue", "info", "circle", "status"] },
  { emoji: "🟡", label: "Yellow circle", keywords: ["yellow", "pending", "warning", "status"] },
  { emoji: "🟠", label: "Orange circle", keywords: ["orange", "circle", "status"] },
  { emoji: "🔴", label: "Red circle", keywords: ["red", "urgent", "stop", "live", "record", "status"] },
  { emoji: "🟣", label: "Purple circle", keywords: ["purple", "circle", "status"] },

  // Food, Nature, Travel & Animals
  { emoji: "☕", label: "Hot beverage", keywords: ["coffee", "tea", "cafe", "break", "morning"] },
  { emoji: "🍕", label: "Pizza", keywords: ["pizza", "food", "dinner", "lunch", "party"] },
  { emoji: "🍎", label: "Red apple", keywords: ["apple", "fruit", "food", "health", "school"] },
  { emoji: "🥑", label: "Avocado", keywords: ["avocado", "food", "healthy", "green"] },
  { emoji: "🌸", label: "Cherry blossom", keywords: ["flower", "spring", "bloom", "pink", "nature"] },
  { emoji: "🌻", label: "Sunflower", keywords: ["sunflower", "flower", "summer", "bright", "nature"] },
  { emoji: "🍀", label: "Four leaf clover", keywords: ["luck", "clover", "green", "irish", "fortune"] },
  { emoji: "🌍", label: "Globe showing Europe-Africa", keywords: ["earth", "world", "globe", "planet", "travel"] },
  { emoji: "🏔️", label: "Snow-capped mountain", keywords: ["mountain", "peak", "hike", "nature", "summit"] },
  { emoji: "🏖️", label: "Beach with umbrella", keywords: ["beach", "vacation", "holiday", "summer", "travel"] },
  { emoji: "🚗", label: "Automobile", keywords: ["car", "drive", "commute", "vehicle", "transport"] },
  { emoji: "✈️", label: "Airplane", keywords: ["flight", "plane", "travel", "trip", "airport"] },
  { emoji: "🚆", label: "Train", keywords: ["train", "transit", "rail", "commute", "travel"] },
  { emoji: "🐶", label: "Dog face", keywords: ["dog", "pet", "puppy", "animal"] },
  { emoji: "🐱", label: "Cat face", keywords: ["cat", "pet", "kitty", "animal"] },
  { emoji: "🦊", label: "Fox", keywords: ["fox", "animal", "clever"] },
  { emoji: "🦋", label: "Butterfly", keywords: ["butterfly", "nature", "transform", "beauty"] },
  { emoji: "🐝", label: "Honeybee", keywords: ["bee", "busy", "honey", "nature"] },
  { emoji: "🦉", label: "Owl", keywords: ["owl", "wise", "night", "bird"] },
];

/** Default icon list preserved for Random selection & quick access. */
export const DEFAULT_PAGE_ICONS: readonly string[] = ICON_CATALOG.slice(0, 41).map(
  (entry) => entry.emoji
);

const MAX_KEYBOARD_ICON_GRAPHEMES = 4;

/** Splits a string into user-perceived grapheme clusters. */
export function splitGraphemes(input: string): string[] {
  if (!input) return [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(input), (seg) => seg.segment);
  }
  return Array.from(input);
}

/** Validates whether `value` is a safe image URL suitable for `<img>` / `<link rel="icon">`. */
export function isImageIconUrl(value?: string | null): boolean {
  if (!value || typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048 || /\s/.test(trimmed)) return false;

  if (/^data:image\/(png|jpe?g|gif|webp|avif|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }

  if (/^\/[^\s]+\.(png|jpe?g|gif|webp|avif|svg|ico)(\?[^\s#]*)?$/i.test(trimmed)) {
    return true;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        Boolean(parsed.hostname)
      );
    } catch {
      return false;
    }
  }

  return false;
}

/** Normalizes a pasted/typed image URL icon or returns `null` if invalid/unsafe. */
export function normalizeImageIconUrl(raw: string): string | null {
  const trimmed = raw.trim();
  return isImageIconUrl(trimmed) ? trimmed : null;
}

/**
 * Normalizes direct keyboard input (emoji, Unicode symbol, or short 1–4 char monogram)
 * or valid image URL into a safe storable icon string.
 */
export function normalizeKeyboardIcon(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const imageUrl = normalizeImageIconUrl(trimmed);
  if (imageUrl) return imageUrl;

  const cleaned = trimmed.replace(/[\r\n\t]+/g, " ").trim();
  const graphemes = splitGraphemes(cleaned);
  if (graphemes.length === 0) return undefined;
  return graphemes.slice(0, MAX_KEYBOARD_ICON_GRAPHEMES).join("");
}

/** Sanitizes persisted/imported icon values so unsafe URIs never enter DOM attributes. */
export function sanitizeIconValue(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(javascript|vbscript|data|blob|file):/i.test(trimmed)) {
    return isImageIconUrl(trimmed) ? trimmed : undefined;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return isImageIconUrl(trimmed) ? trimmed : undefined;
  }
  return trimmed.slice(0, 128);
}

/** True when `value` is a multi-character text/symbol badge (not an image URL or single emoji). */
export function isCompactTextIcon(value?: string | null): boolean {
  if (!value || isImageIconUrl(value)) return false;
  return splitGraphemes(value).length > 1;
}

/** Searches `ICON_CATALOG` by descriptive words, emoticons (`:)`, `:D`, `<3`), or literal emoji. */
export function searchIconCatalog(query: string): IconCatalogEntry[] {
  const trimmed = query.trim();
  if (!trimmed) return [...ICON_CATALOG];

  const lower = trimmed.toLowerCase();
  const terms = lower.split(/\s+/).filter(Boolean);
  const scored: { entry: IconCatalogEntry; score: number }[] = [];

  for (const entry of ICON_CATALOG) {
    let score = 0;

    if (entry.emoji === trimmed) {
      score = 1000;
    } else if (entry.emoticons) {
      for (const emo of entry.emoticons) {
        const emoLower = emo.toLowerCase();
        if (emoLower === lower) {
          score = Math.max(score, 900);
        } else if (lower.length >= 2 && emoLower.startsWith(lower)) {
          score = Math.max(score, 650);
        }
      }
    }

    if (score === 0) {
      const labelLower = entry.label.toLowerCase();
      const allTermsMatch = terms.every(
        (term) =>
          entry.emoji.includes(term) ||
          labelLower.includes(term) ||
          entry.keywords.some((kw) => kw.includes(term)) ||
          entry.emoticons?.some((emo) => emo.toLowerCase().includes(term))
      );
      if (allTermsMatch) {
        score = 100;
        if (labelLower === lower || entry.keywords.some((kw) => kw === lower)) {
          score = 800;
        } else if (
          labelLower.startsWith(lower) ||
          entry.keywords.some((kw) => kw.startsWith(lower))
        ) {
          score = 500;
        }
      }
    }

    if (score > 0) {
      scored.push({ entry, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.entry);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Builds a browser `<link rel="icon">` href for an image URL or SVG-wrapped emoji/keyboard icon. */
export function buildIconFaviconHref(icon?: string | null): string | null {
  if (!icon) return null;
  const trimmed = icon.trim();
  if (!trimmed) return null;
  if (isImageIconUrl(trimmed)) return trimmed;

  const graphemes = splitGraphemes(trimmed).slice(0, MAX_KEYBOARD_ICON_GRAPHEMES);
  if (graphemes.length === 0) return null;
  const glyph = graphemes.join("");
  const fontSize =
    graphemes.length === 1
      ? 78
      : graphemes.length === 2
        ? 54
        : graphemes.length === 3
          ? 40
          : 32;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<style>text{fill:#18181b}@media(prefers-color-scheme:dark){text{fill:#fafafa}}</style>` +
    `<text x="50" y="54" font-size="${fontSize}" font-family="system-ui,-apple-system,Segoe UI Emoji,Apple Color Emoji,Noto Color Emoji,sans-serif" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(glyph)}</text>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
