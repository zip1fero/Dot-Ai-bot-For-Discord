// Επικοινωνία με το Gemini
const { GoogleGenAI } = require('@google/genai');
const store = require('./store');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
// Εφεδρικά μοντέλα, με σειρά, αν το επιλεγμένο δεν απαντήσει
const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'];
const TIMEOUT_MS = 25_000; // αν ένα μοντέλο δεν απαντήσει σε 25s, πάμε στο επόμενο
let searchPausedUntil = 0;

// Μνήμη συζήτησης ανά κανάλι (στη RAM, χάνεται στο restart)
const histories = new Map();

function resetHistory(channelId) {
  histories.delete(channelId);
}

// Βρίσκει σημειώσεις του admin που ταιριάζουν με την ερώτηση
function relevantNotes(text) {
  const t = text.toLowerCase();
  return store.notes.filter(
    (n) => (n.name && t.includes(n.name.toLowerCase())) || (n.game && t.includes(n.game.toLowerCase()))
  );
}

function systemPrompt(extraContext) {
  const c = store.config;
  let s =
    `${c.personality}\n\n` +
    `Απάντα πάντα στα ${c.language}, εκτός αν ο χρήστης γράψει σε άλλη γλώσσα. ` +
    `Οι απαντήσεις εμφανίζονται στο Discord: χρησιμοποίησε markdown του Discord και κράτα τες κάτω από 1800 χαρακτήρες όταν γίνεται. ` +
    `Αν δεν είσαι σίγουρος για κάτι (π.χ. αλλαγές από νέο patch), πες το.\n` +
    `Σήμερα είναι ${new Date().toLocaleDateString('el-GR')}.`;
  if (extraContext) s += `\n\n${extraContext}`;
  return s;
}

/**
 * @param {object} opts
 * @param {string} opts.channelId
 * @param {string} opts.userName
 * @param {string} opts.question
 * @param {string} [opts.extraContext] π.χ. δεδομένα XP
 */
// Καλεί το Gemini με δοκιμές στη σειρά: επιλεγμένο μοντέλο (+search) -> χωρίς search -> εφεδρικά μοντέλα
async function generate(contents, systemInstruction, { search = false, tools } = {}) {
  const c = store.config;
  const call = (model, withSearch) =>
    Promise.race([
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          ...(withSearch ? { tools: [{ googleSearch: {} }] } : tools ? { tools } : {}),
        },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`δεν απάντησε σε ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS)),
    ]);

  const useSearch = search && !tools && Date.now() > searchPausedUntil;
  const attempts = [[c.model, useSearch]];
  if (useSearch) attempts.push([c.model, false]);
  for (const m of FALLBACK_MODELS) if (m !== c.model) attempts.push([m, false]);
  let lastErr;
  for (const [model, withSearch] of attempts) {
    try {
      return await call(model, withSearch);
    } catch (e) {
      lastErr = e;
      const msg = String(e.message);
      if (withSearch && msg.includes('429')) {
        // Τέλος το δωρεάν quota της αναζήτησης: παύση για 1 ώρα για να μη χάνεται χρόνος
        searchPausedUntil = Date.now() + 60 * 60 * 1000;
        console.warn('[ai] Το quota της αναζήτησης Google τελείωσε. Απαντάω χωρίς αναζήτηση για 1 ώρα.');
      } else {
        console.warn(`[ai] ${model}${withSearch ? ' +search' : ''} απέτυχε: ${msg.slice(0, 120)}`);
      }
    }
  }
  throw lastErr;
}

/**
 * Μετατρέπει μια εντολή admin σε φυσική γλώσσα σε ενέργειες moderation (function calling).
 * Επιστρέφει { calls: [{ name, args }], text }
 */
async function planActions({ question, people, roles, voiceChannels, tools }) {
  const sys =
    'Είσαι ο βοηθός moderation ενός Discord server. Ένας moderator σου δίνει εντολή. ' +
    'Μετάφρασέ την σε κλήσεις των functions που έχεις. Μπορείς να καλέσεις πολλές functions μαζί.\n' +
    'ΚΑΝΟΝΕΣ:\n' +
    '- Για user_id χρησιμοποίησε ΜΟΝΟ IDs από τη λίστα "Χρήστες". Ποτέ μην εφεύρεις ID.\n' +
    '- Αν η εντολή δεν είναι σαφής ή ο χρήστης δεν είναι στη λίστα, ΜΗΝ καλέσεις function: απάντησε με κείμενο (στα Ελληνικά) τι λείπει.\n' +
    '- "mute"/"σίγαση"/"κλείσ\' του το στόμα" σε γραπτό χωρίς αναφορά σε φωνή = timeout. "suppress"/"mute στο voice"/"κλείσε του το μικρόφωνο" = voice_mute.\n' +
    '- Αν δεν δοθεί διάρκεια για timeout, βάλε 10 λεπτά.\n' +
    '- Αν η εντολή δεν αφορά moderation, απάντησε με κείμενο κανονικά.\n\n' +
    `Χρήστες:\n${people.map((p) => `- ${p.name} → ${p.id}`).join('\n') || '(κανένας)'}\n\n` +
    `Ρόλοι του server: ${roles.join(', ') || '(κανένας)'}\n` +
    `Voice κανάλια: ${voiceChannels.join(', ') || '(κανένα)'}`;
  const res = await generate([{ role: 'user', parts: [{ text: question }] }], sys, {
    tools: [{ functionDeclarations: tools }],
  });
  store.countRequest(res.usageMetadata?.totalTokenCount || 0);
  const parts = res.candidates?.[0]?.content?.parts || [];
  return {
    calls: res.functionCalls || [],
    text: parts.map((p) => p.text || '').join('').trim(),
  };
}

async function ask({ channelId, userName, question, extraContext = '' }) {
  const c = store.config;
  const notes = relevantNotes(question);
  if (notes.length) {
    extraContext +=
      '\n\nΣημειώσεις του admin του server (έχουν προτεραιότητα):\n' +
      notes.map((n) => `- [${n.game || 'γενικό'}] ${n.name}: ${n.text}`).join('\n');
  }

  const history = histories.get(channelId) || [];
  const contents = [...history, { role: 'user', parts: [{ text: `${userName}: ${question}` }] }];

  const res = await generate(contents, systemPrompt(extraContext.trim()), { search: c.webSearch });
  const answer = (res.text || '').trim() || 'Δεν μπόρεσα να βγάλω απάντηση, δοκίμασε ξανά.';
  const tokens = res.usageMetadata?.totalTokenCount || 0;

  history.push(contents.at(-1), { role: 'model', parts: [{ text: answer }] });
  histories.set(channelId, history.slice(-c.historyLength * 2));

  return { answer, tokens };
}

async function listModels() {
  const out = [];
  const pager = await ai.models.list();
  for await (const m of pager) {
    if (m.supportedActions?.includes('generateContent') && m.name.includes('gemini')) {
      out.push(m.name.replace(/^models\//, ''));
    }
  }
  return out;
}

module.exports = { ask, planActions, resetHistory, listModels };
