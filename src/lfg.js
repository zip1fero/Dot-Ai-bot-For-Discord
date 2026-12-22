// LFG (Looking For Group): όταν κάποιος μπαίνει σε temp voice, στέλνει κάρτα "ψάχνει squad"
// σε ένα κανάλι που ορίζεται από το panel, και την ενημερώνει όσο μπαίνουν/βγαίνουν άτομα.
// Όλη η εμφάνιση και η συμπεριφορά ρυθμίζεται από το panel (καρτέλα LFG / Squad).
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActivityType,
  ChannelType,
} = require('discord.js');
const store = require('./store');

const DEBOUNCE_MS = 1500;
const timers = new Map(); // voiceChannelId -> timeout
const busy = new Map(); // voiceChannelId -> Promise (για να μη γίνονται δύο ενημερώσεις μαζί)
const lastPing = new Map(); // userId -> χρόνος τελευταίου ping ρόλου
const deleteTimers = new Map(); // messageId -> timeout

const cfg = (guildId) => store.guild(guildId).lfg; // ρυθμίσεις LFG του server
const STATES = ['open', 'last', 'full', 'closed'];

// Ρυθμίσεις ανά κατηγορία (θέσεις, ρόλος ping), με fallback στις γενικές
function settingsFor(voice) {
  const c = cfg(voice.guild.id);
  const cat = (voice?.parentId && c.categorySettings?.[voice.parentId]) || {};
  return {
    size: voice?.userLimit || Number(cat.squadSize) || c.squadSize || 4,
    pingRole: cat.pingRole || c.pingRole || '',
  };
}

// Είναι αυτό το voice κανάλι ένα από αυτά που παρακολουθούμε;
function isWatched(channel) {
  if (!channel?.guild || channel.type !== ChannelType.GuildVoice) return false;
  const c = cfg(channel.guild.id);
  if (!c.enabled || !c.postChannel) return false;
  if (c.excludedChannels.includes(channel.id)) return false;
  if (c.categories.includes(channel.parentId)) return true;
  return c.voiceChannels.includes(channel.id);
}

// Το παιχνίδι που παίζει ένα μέλος (από το "Playing ..." του Discord)
function gameOf(member) {
  const act = member?.presence?.activities?.find((a) => a.type === ActivityType.Playing);
  if (!act) return null;
  let image = null;
  try {
    image = act.assets?.largeImageURL({ size: 512 }) || null;
  } catch {
    image = null;
  }
  return { name: act.name, details: act.details || act.state || '', image };
}

// Όταν δεν φαίνεται τι παίζει κανείς
function fallbackGame(voice) {
  const c = cfg(voice.guild.id);
  if (c.fallbackGame === 'channel' && voice?.name) return { name: voice.name, details: '', image: null, fallback: true };
  if (c.fallbackGame === 'text' && c.fallbackText) return { name: c.fallbackText, details: '', image: null, fallback: true };
  return null;
}

const slotBar = (n, size) => '▰'.repeat(Math.min(n, size)) + '▱'.repeat(Math.max(size - n, 0));
const toColor = (hex, def) => {
  const n = parseInt(String(hex || '').replace('#', ''), 16);
  return Number.isFinite(n) ? n : def;
};

// Αντικαθιστά τα {user} {game} {count} {size} {free} {channel} και καθαρίζει ό,τι περισσεύει όταν κάτι λείπει
function fill(template, vars, { mentionChannel = false } = {}) {
  const out = String(template || '')
    .replace(/\{(\w+)\}/g, (m, k) => {
      if (k === 'channel') return mentionChannel ? `<#${vars.channelId}>` : vars.channel;
      return k in vars ? String(vars[k] ?? '') : m;
    })
    .replace(/\*\*\s*\*\*/g, '') // **** από κενό {game}
    .replace(/\s*[·|-]\s*$/gm, '') // " · " στο τέλος γραμμής
    .replace(/^\s*[·|-]\s*/gm, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return out;
}

/**
 * Φτιάχνει την κάρτα. Καθαρή συνάρτηση (χωρίς Discord calls): τη χρησιμοποιούν το bot, η προεπισκόπηση και το test.
 * @param {object} s
 * @param {{ name: string, avatar: string }} s.host
 * @param {{ name: string, details?: string, image?: string } | null} s.game
 * @param {{ id: string, name: string, guildId: string }} s.voice
 * @param {string[]} s.players  user IDs όσων είναι μέσα
 * @param {number} s.size       μέγεθος squad
 * @param {boolean} [s.closed]  άδειασε το κανάλι
 * @param {string} [s.footerNote] έξτρα κείμενο στο footer (π.χ. "Δοκιμαστική κάρτα")
 * @param {object} [c] ρυθμίσεις LFG (προεπιλογή: οι αποθηκευμένες)
 */
function buildCard({ host, game, voice, players, size, closed = false, footerNote = '' }, c = cfg(voice.guildId)) {
  const n = players.length;
  const full = n >= size;
  const state = closed ? 'closed' : full ? 'full' : size - n === 1 && size > 2 ? 'last' : 'open';
  const t = c.texts?.[state] || {};
  const show = c.show || {};
  const vars = {
    user: host.name,
    game: game?.name || '',
    count: state === 'full' ? Math.min(n, size) : n,
    size,
    free: Math.max(size - n, 0),
    channel: voice.name || 'voice',
    channelId: voice.id,
  };

  const desc = [fill(t.description, vars, { mentionChannel: true })];
  if (show.details && game?.details && !closed) desc.push(`> ${game.details}`);

  const embed = new EmbedBuilder()
    .setColor(toColor(c.colors?.[state], 0x5865f2))
    .setTitle(fill(t.title, vars).slice(0, 256) || '\u200b')
    .setTimestamp(new Date());
  const description = desc.filter(Boolean).join('\n');
  if (description) embed.setDescription(description.slice(0, 4000));
  if (show.host !== false) embed.setAuthor({ name: `${host.name} · host`.slice(0, 256), iconURL: host.avatar || undefined });

  // Εικόνα: του παιχνιδιού, avatar ή δική σου. Μικρή (thumbnail) ή μεγάλη (banner).
  if (show.image !== false) {
    const src = c.imageSource || 'game';
    const url =
      src === 'custom' ? c.customImage || host.avatar : src === 'avatar' ? host.avatar : game?.image || host.avatar;
    if (url && /^https?:\/\//.test(url)) {
      if (c.imageSize === 'large') embed.setImage(url);
      else embed.setThumbnail(url);
    }
  }

  if (!closed) {
    const fields = [];
    if (show.channel !== false) fields.push({ name: '🔊 Κανάλι', value: `<#${voice.id}>`, inline: true });
    if (show.slots !== false) fields.push({ name: '👥 Θέσεις', value: `\`${slotBar(n, size)}\` **${n}/${size}**`, inline: true });
    if (show.players !== false) {
      const shown = players.slice(0, 10).map((id) => `<@${id}>`).join(' ');
      fields.push({ name: 'Στο squad', value: (shown || '—') + (n > 10 ? ` +${n - 10}` : '') });
    }
    if (fields.length) embed.addFields(fields);
  }
  const footer = [fill(t.footer, vars), footerNote].filter(Boolean).join(' · ');
  if (footer) embed.setFooter({ text: footer.slice(0, 2048) });

  const components = [];
  if (show.button !== false) {
    const emoji = { open: '🎧', last: '⚡', full: '🔒', closed: '💤' }[state];
    const button = new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${voice.guildId}/${voice.id}`)
      .setLabel(fill(t.button, vars).slice(0, 80) || 'Voice')
      .setEmoji(emoji)
      .setDisabled(closed || full);
    components.push(new ActionRowBuilder().addComponents(button));
  }

  return { embeds: [embed], components, state };
}

const memberCard = (member) => ({
  name: member?.displayName || 'Κάποιος',
  avatar: member?.displayAvatarURL({ size: 256 }) || '',
});

// Βρίσκει το κανάλι αποστολής και το μήνυμα μιας κάρτας
async function fetchPost(client, post) {
  const ch = await client.channels.fetch(post.postChannel).catch(() => null);
  if (!ch?.isTextBased()) return null;
  return ch.messages.fetch(post.messageId).catch(() => null);
}

// ---- Σβήσιμο κάρτας μετά από Χ λεπτά (επιβιώνει και από restart) ----
function scheduleDelete(client, item) {
  clearTimeout(deleteTimers.get(item.messageId));
  const ms = Math.max(new Date(item.deleteAt) - Date.now(), 0);
  deleteTimers.set(
    item.messageId,
    setTimeout(async () => {
      deleteTimers.delete(item.messageId);
      const msg = await fetchPost(client, item);
      await msg?.delete().catch(() => {});
      delete store.lfgCleanup[item.messageId];
      store.saveLfgCleanup();
    }, ms)
  );
}

async function close(client, voiceId, voiceInfo) {
  const post = store.lfg[voiceId];
  if (!post) return;
  delete store.lfg[voiceId];
  store.saveLfg();
  const msg = await fetchPost(client, post);
  if (!msg) return;

  const c = cfg(post.guildId);
  const mode = c.onClose || 'keep';
  if (mode === 'delete') return msg.delete().catch(() => {});

  await msg
    .edit(
      buildCard({
        host: post.host,
        game: post.game,
        voice: voiceInfo || { id: voiceId, guildId: post.guildId, name: post.voiceName },
        players: [],
        size: post.size,
        closed: true,
      })
    )
    .catch(() => {});

  if (mode === 'deleteAfter') {
    const item = {
      messageId: post.messageId,
      postChannel: post.postChannel,
      deleteAt: new Date(Date.now() + (Number(c.closeDeleteMinutes) || 5) * 60_000).toISOString(),
    };
    store.lfgCleanup[item.messageId] = item;
    store.saveLfgCleanup();
    scheduleDelete(client, item);
  }
}

async function refresh(client, voiceId) {
  const voice = client.channels.cache.get(voiceId);
  if (!voice) return close(client, voiceId);

  const players = [...voice.members.values()].filter((m) => !m.user.bot);
  const post = store.lfg[voiceId];
  const voiceInfo = { id: voice.id, guildId: voice.guild.id, name: voice.name };

  if (!players.length) return close(client, voiceId, voiceInfo);
  if (!post && !isWatched(voice)) return;

  const { size, pingRole } = settingsFor(voice);
  const ids = players.map((m) => m.id);

  if (post) {
    // Ο host μένει ίδιος. Το παιχνίδι είναι πάντα αυτό που γράφει τώρα το activity του host
    // (ή κάποιου άλλου στο squad). Αν κανείς δεν παίζει, κρατάμε το τελευταίο πραγματικό.
    const host = players.find((m) => m.id === post.hostId);
    const live = gameOf(host) || players.map(gameOf).find(Boolean);
    post.game = live || (post.game && !post.game.fallback ? post.game : fallbackGame(voice));
    post.size = size;
    post.voiceName = voice.name;
    const msg = await fetchPost(client, post);
    if (msg) {
      await msg.edit(buildCard({ host: post.host, game: post.game, voice: voiceInfo, players: ids, size })).catch(() => {});
      store.saveLfg();
      return;
    }
    delete store.lfg[voiceId]; // κάποιος έσβησε το μήνυμα: στέλνουμε καινούριο
  }

  const c = cfg(voice.guild.id);
  const target = await client.channels.fetch(c.postChannel).catch(() => null);
  // Ασφάλεια: η κάρτα πάει μόνο σε κανάλι του ίδιου server
  if (!target?.isTextBased() || target.guildId !== voice.guild.id)
    return console.warn(`[lfg] ${voice.guild.name}: το κανάλι για τις κάρτες δεν βρέθηκε σε αυτόν τον server.`);

  // Host: όποιος ήταν host πριν (αν είναι ακόμα μέσα), αλλιώς ο πρώτος της λίστας
  const hostMember = players.find((m) => m.id === post?.hostId) || players[0];
  const game = gameOf(hostMember) || players.map(gameOf).find(Boolean) || fallbackGame(voice);
  const host = memberCard(hostMember);

  // Ping με cooldown ανά χρήστη
  const cooldown = (Number(c.pingCooldown) || 0) * 60_000;
  const canPing = pingRole && Date.now() - (lastPing.get(hostMember.id) || 0) >= cooldown;
  if (canPing) lastPing.set(hostMember.id, Date.now());

  const { state, ...card } = buildCard({ host, game, voice: voiceInfo, players: ids, size });
  const sent = await target
    .send({
      ...(canPing ? { content: `<@&${pingRole}>` } : {}),
      ...card,
      allowedMentions: { roles: canPing ? [pingRole] : [] },
    })
    .catch((e) => console.warn('[lfg] Αποτυχία αποστολής:', e.message));
  if (!sent) return;

  store.lfg[voiceId] = {
    messageId: sent.id,
    postChannel: target.id,
    guildId: voice.guild.id,
    voiceName: voice.name,
    hostId: hostMember.id,
    host,
    game,
    size,
    created: new Date().toISOString(),
  };
  store.saveLfg();
}

// Ενημέρωση με μικρή καθυστέρηση: όταν μπαίνουν πολλοί μαζί, γίνεται ένα edit αντί για πολλά.
// Για νέα κάρτα περιμένει όσο λέει η ρύθμιση "καθυστέρηση", για να μη βγαίνουν κάρτες από όσους μπαινοβγαίνουν.
function schedule(client, voiceId) {
  const isNew = !store.lfg[voiceId];
  const guildId = client.channels.cache.get(voiceId)?.guild?.id || store.lfg[voiceId]?.guildId;
  const joinDelay = isNew && guildId ? Number(cfg(guildId).joinDelay) || 0 : 0;
  const delay = Math.max(DEBOUNCE_MS, joinDelay * 1000);
  clearTimeout(timers.get(voiceId));
  timers.set(
    voiceId,
    setTimeout(() => {
      timers.delete(voiceId);
      const prev = busy.get(voiceId) || Promise.resolve();
      const next = prev
        .then(() => refresh(client, voiceId))
        .catch((e) => console.error('[lfg]', e))
        .finally(() => {
          if (busy.get(voiceId) === next) busy.delete(voiceId);
        });
      busy.set(voiceId, next);
    }, delay)
  );
}

function onVoiceState(client, oldState, newState) {
  if (oldState.channelId === newState.channelId) return; // mute/deafen κλπ, όχι μετακίνηση
  for (const id of [oldState.channelId, newState.channelId]) {
    if (!id) continue;
    if (store.lfg[id] || isWatched(client.channels.cache.get(id))) schedule(client, id);
  }
}

// Όταν κάποιος στο voice ξεκινάει ή αλλάζει παιχνίδι, ενημερώνεται η κάρτα
function onPresence(client, oldPresence, newPresence) {
  const member = newPresence?.member;
  const voiceId = member?.voice?.channelId;
  if (!voiceId || !store.lfg[voiceId]) return;
  const before = gameOf({ presence: oldPresence })?.name || '';
  const after = gameOf(member)?.name || '';
  if (before !== after) schedule(client, voiceId);
}

function onChannelDelete(client, channel) {
  if (store.lfg[channel.id]) close(client, channel.id, { id: channel.id, guildId: channel.guildId, name: channel.name });
}

// Μετά από restart: ενημερώνει τις κάρτες που είχαν μείνει ανοιχτές και ξαναπρογραμματίζει τα σβησίματα
function resume(client) {
  for (const id of Object.keys(store.lfg)) schedule(client, id);
  for (const item of Object.values(store.lfgCleanup)) scheduleDelete(client, item);
}

// ---- Για το panel: προεπισκόπηση και δοκιμαστική κάρτα ----
const SAMPLE_GAME = { name: 'Call of Duty®', details: 'Warzone · Resurgence', image: null };

function sampleCard(state, settings, host, { voice, playerId } = {}) {
  const size = Number(settings.squadSize) || 4;
  const count = { open: Math.max(1, size - 2), last: size - 1, full: size, closed: 0 }[state] ?? 1;
  return buildCard(
    {
      host,
      game: SAMPLE_GAME,
      voice: voice || { id: '0', guildId: '0', name: 'Squad Room' },
      players: Array.from({ length: count }, (_, i) => playerId || String(i + 1)),
      size,
      closed: state === 'closed',
    },
    settings
  );
}

function preview(state, settings, host) {
  const { embeds, components } = sampleCard(state, settings, host);
  return { embed: embeds[0].toJSON(), button: components[0]?.toJSON().components[0] || null };
}

// Στέλνει δοκιμαστική κάρτα στο κανάλι των καρτών. Ως "παίκτες" μπαίνει ο owner, για να μη φαίνεται @unknown.
async function sendTest(client, guildId, state, host, ownerId) {
  const c = cfg(guildId);
  const target = await client.channels.fetch(c.postChannel).catch(() => null);
  if (!target?.isTextBased() || target.guildId !== guildId) throw new Error('Διάλεξε πρώτα κανάλι για τις κάρτες και πάτα Αποθήκευση.');
  const voice = { id: target.id, guildId: target.guildId, name: target.name };
  const { embeds, components } = sampleCard(state, c, host, { voice, playerId: ownerId });
  embeds[0].setFooter({ text: '🧪 Δοκιμαστική κάρτα από το admin panel' });
  await target.send({ embeds, components, allowedMentions: { parse: [] } });
}

module.exports = { onVoiceState, onPresence, onChannelDelete, resume, buildCard, isWatched, preview, sendTest, STATES };
