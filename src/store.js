// Απλή αποθήκευση σε JSON αρχεία στον φάκελο data/
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DIR, { recursive: true });

const DEFAULT_CONFIG = {
  enabled: true,
  model: 'gemini-3.5-flash-lite',
  language: 'Ελληνικά',
  personality:
    'Είσαι ένας φιλικός και χαλαρός βοηθός σε ένα gaming Discord server. ' +
    'Ξέρεις πολλά για FPS games (Valorant, CS2, Apex Legends, Overwatch 2, Call of Duty, Fortnite, Rainbow Six Siege κ.ά.) ' +
    'και για League of Legends: χαρακτήρες/agents/champions, ικανότητες, builds, runes, loadouts, meta και tips. ' +
    'Απαντάς και σε γενικές ερωτήσεις. Δίνεις σύντομες, ξεκάθαρες απαντήσεις.',
  webSearch: true,
  historyLength: 10,
  dailyLimit: 300,
  allowedChannels: [], // κενό = όλα τα κανάλια
  blockedUsers: [],
  commands: { ask: true, character: true, build: true, xp: true, reset: true, help: true },
  xpTracking: true,
  mee6Lookup: true,
  // ---- Ανά server (βλ. GUILD_KEYS): προεπιλογές για κάθε server ----
  aiEnabled: true, // AI απαντήσεις σε αυτόν τον server
  aiModeration: true, // οι moderators μπορούν να δίνουν εντολές με tag ("κάνε kick τον @Χ")
  confirmDangerous: true, // κουμπί επιβεβαίωσης πριν από kick/ban
  modLogChannel: '', // κανάλι όπου γράφονται όλες οι ενέργειες moderation
  automod: {
    enabled: true,
    badWords: [],
    blockInvites: true, // invites άλλων Discord servers
    blockLinks: false, // όλα τα links
    spamCount: 6, // πάνω από τόσα μηνύματα...
    spamSeconds: 5, // ...σε τόσα δευτερόλεπτα = spam
    maxMentions: 5,
    warnThreshold: 3, // στις τόσες προειδοποιήσεις -> αυτόματο timeout (0 = ποτέ)
    timeoutMinutes: 10,
    exemptRoles: [],
  },
  // ---- LFG (temp voice -> κάρτα "ψάχνει squad") ----
  lfg: {
    enabled: false,
    postChannel: '', // κανάλι όπου στέλνονται οι κάρτες
    categories: [], // κατηγορίες όπου το temp voice bot φτιάχνει κανάλια
    voiceChannels: [], // επιπλέον συγκεκριμένα voice κανάλια
    excludedChannels: [], // π.χ. το "Join to create" κανάλι
    pingRole: '', // ρόλος που γίνεται ping σε κάθε νέα κάρτα (κενό = κανένας)
    squadSize: 4, // θέσεις όταν το voice δεν έχει όριο ατόμων
    categorySettings: {}, // { categoryId: { squadSize, pingRole } } — υπερισχύει των γενικών
    // Εμφάνιση
    colors: { open: '#22c55e', last: '#f59e0b', full: '#ef4444', closed: '#4b5563' },
    texts: {
      open: {
        title: '🎮 Ψάχνει squad · {game}',
        description: '**{user}** μπήκε στο voice και ψάχνει συμπαίκτες. Έλα μέσα!',
        button: 'Μπες στο voice',
        footer: 'Ενημερώνεται αυτόματα',
      },
      last: {
        title: '🔥 Μία θέση ακόμα · {game}',
        description: 'Το squad του **{user}** θέλει έναν ακόμα για να γεμίσει!',
        button: 'Πάρε την τελευταία θέση',
        footer: 'Ενημερώνεται αυτόματα',
      },
      full: {
        title: '🔒 {count}/{size} · Γέμισε το squad!',
        description: 'Καλή μάχη στο **{game}**! 🎯',
        button: 'Γεμάτο',
        footer: 'Squad γεμάτο',
      },
      closed: {
        title: '💤 Το squad έκλεισε · {game}',
        description: 'Όλοι αποσυνδέθηκαν από το κανάλι.',
        button: 'Έκλεισε',
        footer: 'Έκλεισε',
      },
    },
    show: { host: true, players: true, slots: true, channel: true, details: true, image: true, button: true },
    imageSource: 'game', // game | avatar | custom
    imageSize: 'thumbnail', // thumbnail | large
    customImage: '',
    fallbackGame: 'channel', // channel | text | none — τι γράφει όταν δεν φαίνεται το παιχνίδι
    fallbackText: '',
    // Κατά του spam
    joinDelay: 5, // δευτερόλεπτα που πρέπει να μείνει κάποιος πριν βγει κάρτα
    pingCooldown: 15, // λεπτά: ο ίδιος χρήστης κάνει ping τον ρόλο το πολύ μία φορά σε τόσα
    // Όταν αδειάσει το κανάλι
    onClose: 'keep', // keep | deleteAfter | delete
    closeDeleteMinutes: 10,
  },
};

function file(name) {
  return path.join(DIR, name + '.json');
}

function read(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return structuredClone(fallback);
  }
}

function write(name, value) {
  const tmp = file(name) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file(name));
}

const savedConfig = read('config', {});

// Συγχωνεύει τις αποθηκευμένες ρυθμίσεις LFG με τις προεπιλογές (και στα εσωτερικά αντικείμενα)
function mergeLfg(saved = {}) {
  const d = DEFAULT_CONFIG.lfg;
  const texts = {};
  for (const k of Object.keys(d.texts)) texts[k] = { ...d.texts[k], ...saved.texts?.[k] };
  return {
    ...d,
    ...saved,
    colors: { ...d.colors, ...saved.colors },
    show: { ...d.show, ...saved.show },
    categorySettings: { ...saved.categorySettings },
    texts,
  };
}

// Ρυθμίσεις που είναι ξεχωριστές για κάθε server
const GUILD_KEYS = ['aiEnabled', 'aiModeration', 'confirmDangerous', 'modLogChannel', 'automod', 'lfg'];

function mergeGuild(saved = {}) {
  const d = DEFAULT_CONFIG;
  return {
    aiEnabled: saved.aiEnabled ?? d.aiEnabled,
    aiModeration: saved.aiModeration ?? d.aiModeration,
    confirmDangerous: saved.confirmDangerous ?? d.confirmDangerous,
    modLogChannel: saved.modLogChannel ?? d.modLogChannel,
    automod: { ...d.automod, ...saved.automod },
    lfg: mergeLfg(saved.lfg),
  };
}

// Παλιές ρυθμίσεις (πριν γίνουν ανά server): περνάνε στον server όπου ανήκουν, στο πρώτο ξεκίνημα
const legacy = savedConfig.guilds
  ? null
  : GUILD_KEYS.some((k) => k in savedConfig)
    ? Object.fromEntries(GUILD_KEYS.filter((k) => k in savedConfig).map((k) => [k, savedConfig[k]]))
    : null;

const globalConfig = { ...DEFAULT_CONFIG, ...savedConfig, commands: { ...DEFAULT_CONFIG.commands, ...savedConfig.commands } };
for (const k of GUILD_KEYS) delete globalConfig[k];
globalConfig.guilds = savedConfig.guilds || {};

const store = {
  config: globalConfig,
  legacy,
  GUILD_KEYS,
  // Οι ρυθμίσεις ενός server (με προεπιλογές για ό,τι δεν έχει οριστεί)
  guild(guildId) {
    return mergeGuild(this.config.guilds[guildId]);
  },
  saveGuild(guildId, patch) {
    const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => GUILD_KEYS.includes(k)));
    const merged = mergeGuild({ ...this.guild(guildId), ...clean });
    this.config.guilds = { ...this.config.guilds, [guildId]: merged };
    write('config', this.config);
    return merged;
  },
  // Καλείται όταν συνδεθεί το bot: βάζει τις παλιές ρυθμίσεις στον σωστό server
  migrateLegacy(guilds) {
    if (!this.legacy) return null;
    const l = this.legacy;
    const ids = [l.lfg?.postChannel, l.modLogChannel, ...(l.lfg?.categories || []), ...(l.lfg?.voiceChannels || [])].filter(Boolean);
    const target = guilds.find((g) => ids.some((id) => g.channels.cache.has(id))) || (guilds.length === 1 ? guilds[0] : null);
    if (!target) return null;
    this.saveGuild(target.id, l);
    this.legacy = null;
    return target;
  },
  warnings: read('warnings', {}), // { guildId: { userId: [{ id, reason, mod, time }] } }
  saveWarnings() {
    write('warnings', this.warnings);
  },
  notes: read('notes', []), // [{ id, game, name, text }]
  logs: read('logs', []), // [{ time, user, userId, guild, source, question, answer, tokens }]
  stats: read('stats', { day: '', todayCount: 0, totalRequests: 0, totalTokens: 0 }),
  xp: read('xp', {}), // { guildId: { userId: { level, xp, bot, updated } } }
  lfg: read('lfg', {}), // { voiceChannelId: { messageId, postChannel, guildId, hostId, host, game, size, created } }
  saveLfg() {
    write('lfg', this.lfg);
  },
  lfgCleanup: read('lfg-cleanup', {}), // { messageId: { messageId, postChannel, deleteAt } }
  saveLfgCleanup() {
    write('lfg-cleanup', this.lfgCleanup);
  },
  defaults: DEFAULT_CONFIG,
  mergeLfg,
  mergeGuild,

  saveConfig(patch) {
    patch = Object.fromEntries(Object.entries(patch).filter(([k]) => !GUILD_KEYS.includes(k) && k !== 'guilds'));
    this.config = { ...this.config, ...patch };
    write('config', this.config);
    return this.config;
  },
  saveNotes() {
    write('notes', this.notes);
  },
  addLog(entry) {
    this.logs.unshift({ time: new Date().toISOString(), ...entry });
    this.logs = this.logs.slice(0, 500);
    write('logs', this.logs);
  },
  // Επιστρέφει false αν ξεπεράστηκε το ημερήσιο όριο
  countRequest(tokens = 0) {
    const today = new Date().toISOString().slice(0, 10);
    if (this.stats.day !== today) Object.assign(this.stats, { day: today, todayCount: 0 });
    this.stats.todayCount++;
    this.stats.totalRequests++;
    this.stats.totalTokens += tokens;
    write('stats', this.stats);
  },
  limitReached() {
    const today = new Date().toISOString().slice(0, 10);
    return this.stats.day === today && this.stats.todayCount >= this.config.dailyLimit;
  },
  setXp(guildId, userId, data) {
    this.xp[guildId] ??= {};
    this.xp[guildId][userId] = { ...this.xp[guildId][userId], ...data, updated: new Date().toISOString() };
    write('xp', this.xp);
  },
};

module.exports = store;
