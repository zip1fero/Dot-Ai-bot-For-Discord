// LFG (Looking For Group): όταν κάποιος μπαίνει σε temp voice, στέλνει κάρτα "ψάχνει squad"
// σε ένα κανάλι που ορίζεται από το panel, και την ενημερώνει όσο μπαίνουν/βγαίνουν άτομα.
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActivityType,
  ChannelType,
} = require('discord.js');
const store = require('./store');

const COLORS = { open: 0x22c55e, last: 0xf59e0b, full: 0xef4444, closed: 0x4b5563 };
const DEBOUNCE_MS = 1500;
const timers = new Map(); // voiceChannelId -> timeout
const busy = new Map(); // voiceChannelId -> Promise (για να μη γίνονται δύο ενημερώσεις μαζί)

const cfg = () => store.config.lfg;

// Είναι αυτό το voice κανάλι ένα από αυτά που παρακολουθούμε;
function isWatched(channel) {
  const c = cfg();
  if (!c.enabled || !c.postChannel || !channel) return false;
  if (channel.type !== ChannelType.GuildVoice) return false;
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
    image = act.assets?.largeImageURL({ size: 256 }) || null;
  } catch {
    image = null;
  }
  return { name: act.name, details: act.details || act.state || '', image };
}

const slotBar = (n, size) => {
  const filled = Math.min(n, size);
  return '▰'.repeat(filled) + '▱'.repeat(Math.max(size - filled, 0));
};

/**
 * Φτιάχνει την κάρτα. Καθαρή συνάρτηση (χωρίς Discord calls) για να δοκιμάζεται εύκολα.
 * @param {object} s
 * @param {{ name: string, avatar: string }} s.host
 * @param {{ name: string, details?: string, image?: string } | null} s.game
 * @param {{ id: string, name: string, guildId: string }} s.voice
 * @param {string[]} s.players  user IDs όσων είναι μέσα
 * @param {number} s.size       μέγεθος squad
 * @param {boolean} [s.closed]  άδειασε το κανάλι
 */
function buildCard({ host, game, voice, players, size, closed = false }) {
  const n = players.length;
  const full = n >= size;
  const state = closed ? 'closed' : full ? 'full' : size - n === 1 ? 'last' : 'open';

  const title = {
    open: `🎮 Ψάχνει squad${game ? ` · ${game.name}` : ''}`,
    last: `🔥 Μία θέση ακόμα${game ? ` · ${game.name}` : ''}`,
    full: `🔒 ${Math.min(n, size)}/${size} · Γέμισε το squad!`,
    closed: `💤 Το squad έκλεισε${game ? ` · ${game.name}` : ''}`,
  }[state];

  const lines = [];
  if (state === 'full') lines.push(`Καλή μάχη${game ? ` στο **${game.name}**` : ''}! 🎯`);
  else if (state === 'closed') lines.push('Όλοι αποσυνδέθηκαν από το κανάλι.');
  else lines.push(`**${host.name}** μπήκε στο voice και ψάχνει συμπαίκτες. Έλα μέσα!`);
  if (game?.details && state !== 'closed') lines.push(`> ${game.details}`);

  const embed = new EmbedBuilder()
    .setColor(COLORS[state])
    .setAuthor({ name: `${host.name} · host`, iconURL: host.avatar || undefined })
    .setTitle(title)
    .setDescription(lines.join('\n'))
    .setThumbnail(game?.image || host.avatar || null)
    .setTimestamp(new Date());

  if (!closed) {
    const shown = players.slice(0, 10).map((id) => `<@${id}>`).join(' ');
    const more = n > 10 ? ` +${n - 10}` : '';
    embed.addFields(
      { name: '🔊 Κανάλι', value: `<#${voice.id}>`, inline: true },
      { name: '👥 Θέσεις', value: `\`${slotBar(n, size)}\` **${n}/${size}**`, inline: true },
      { name: 'Στο squad', value: (shown || '—') + more }
    );
    embed.setFooter({ text: full ? 'Squad γεμάτο · ενημερώνεται αυτόματα' : 'Ενημερώνεται αυτόματα' });
  } else {
    embed.setFooter({ text: 'Έκλεισε' });
  }

  const button = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setURL(`https://discord.com/channels/${voice.guildId}/${voice.id}`)
    .setLabel(closed ? 'Έκλεισε' : full ? 'Γεμάτο' : 'Μπες στο voice')
    .setEmoji(closed ? '💤' : full ? '🔒' : '🎧')
    .setDisabled(closed || full);

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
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

async function close(client, voiceId, voiceInfo) {
  const post = store.lfg[voiceId];
  if (!post) return;
  delete store.lfg[voiceId];
  store.saveLfg();
  const msg = await fetchPost(client, post);
  if (!msg) return;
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
}

async function refresh(client, voiceId) {
  const voice = client.channels.cache.get(voiceId);
  if (!voice) return close(client, voiceId);

  const players = [...voice.members.values()].filter((m) => !m.user.bot);
  const post = store.lfg[voiceId];
  const voiceInfo = { id: voice.id, guildId: voice.guild.id, name: voice.name };

  if (!players.length) return close(client, voiceId, voiceInfo);
  if (!post && !isWatched(voice)) return;

  const size = voice.userLimit || cfg().squadSize || 4;
  const ids = players.map((m) => m.id);

  if (post) {
    // Ο host μένει ίδιος. Το παιχνίδι συμπληρώνεται αν δεν το ξέραμε.
    if (!post.game) post.game = players.map(gameOf).find(Boolean) || null;
    post.size = size;
    const msg = await fetchPost(client, post);
    if (msg) {
      await msg.edit(buildCard({ host: post.host, game: post.game, voice: voiceInfo, players: ids, size })).catch(() => {});
      store.saveLfg();
      return;
    }
    delete store.lfg[voiceId]; // το μήνυμα σβήστηκε: στέλνουμε καινούριο
  }

  const target = await client.channels.fetch(cfg().postChannel).catch(() => null);
  if (!target?.isTextBased()) return console.warn('[lfg] Το κανάλι αποστολής δεν βρέθηκε ή δεν είναι κειμένου.');

  // Host: όποιος μπήκε πρώτος από όσους είναι μέσα
  const hostMember = players.find((m) => m.id === post?.hostId) || players[0];
  const game = gameOf(hostMember) || players.map(gameOf).find(Boolean) || null;
  const host = memberCard(hostMember);
  const role = cfg().pingRole;

  const sent = await target
    .send({
      ...(role ? { content: `<@&${role}>` } : {}),
      ...buildCard({ host, game, voice: voiceInfo, players: ids, size }),
      allowedMentions: { roles: role ? [role] : [] },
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

// Ενημέρωση με μικρή καθυστέρηση: όταν μπαίνουν πολλοί μαζί, γίνεται ένα edit αντί για πολλά
function schedule(client, voiceId) {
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
    }, DEBOUNCE_MS)
  );
}

function onVoiceState(client, oldState, newState) {
  if (oldState.channelId === newState.channelId) return; // mute/deafen κλπ, όχι μετακίνηση
  for (const id of [oldState.channelId, newState.channelId]) {
    if (!id) continue;
    if (store.lfg[id] || isWatched(client.channels.cache.get(id))) schedule(client, id);
  }
}

function onChannelDelete(client, channel) {
  if (store.lfg[channel.id]) close(client, channel.id, { id: channel.id, guildId: channel.guildId, name: channel.name });
}

// Μετά από restart: ενημερώνει τις κάρτες που είχαν μείνει ανοιχτές
function resume(client) {
  for (const id of Object.keys(store.lfg)) schedule(client, id);
}

module.exports = { onVoiceState, onChannelDelete, resume, buildCard, isWatched };
