// XP / levels από άλλα bots του server.
// 1) MEE6: διαβάζει το δημόσιο leaderboard του server (πρέπει να είναι public στο dashboard του MEE6).
// 2) Οποιοδήποτε άλλο leveling bot (Arcane, Tatsu, Amari, Lurkr...): το bot "ακούει" τα μηνύματα
//    level-up που στέλνουν (π.χ. "GG @user, you just advanced to level 12!") και κρατάει το τελευταίο level.
const store = require('./store');

const mee6Cache = new Map(); // guildId -> { time, players }

async function mee6Leaderboard(guildId) {
  const cached = mee6Cache.get(guildId);
  if (cached && Date.now() - cached.time < 2 * 60 * 1000) return cached.players;
  const players = [];
  for (let page = 0; page < 5; page++) {
    const res = await fetch(
      `https://mee6.xyz/api/plugins/levels/leaderboard/${guildId}?page=${page}&limit=1000`
    );
    if (!res.ok) break; // ιδιωτικό leaderboard ή δεν υπάρχει MEE6
    const data = await res.json();
    players.push(...(data.players || []));
    if (!data.players || data.players.length < 1000) break;
  }
  mee6Cache.set(guildId, { time: Date.now(), players });
  return players;
}

async function getXp(guildId, userId) {
  const results = [];
  if (store.config.mee6Lookup) {
    try {
      const players = await mee6Leaderboard(guildId);
      const i = players.findIndex((p) => p.id === userId);
      if (i >= 0) {
        const p = players[i];
        const [cur, needed] = p.detailed_xp || [];
        results.push({
          bot: 'MEE6',
          level: p.level,
          xp: p.xp,
          rank: i + 1,
          progress: cur != null ? `${cur}/${needed} XP για το επόμενο level` : undefined,
          messages: p.message_count,
        });
      }
    } catch (e) {
      console.warn('[xp] MEE6 lookup απέτυχε:', e.message);
    }
  }
  const tracked = store.xp[guildId]?.[userId];
  if (tracked) results.push({ ...tracked, bot: tracked.bot + ' (από μήνυμα level-up)' });
  return results;
}

function formatXp(name, results) {
  if (!results.length) return `Δεν βρήκα XP για τον/την ${name}.`;
  return results
    .map((r) => {
      const parts = [`**${r.bot}**: level ${r.level ?? '?'}`];
      if (r.xp != null) parts.push(`${Number(r.xp).toLocaleString('el-GR')} XP`);
      if (r.rank) parts.push(`#${r.rank} στον server`);
      if (r.progress) parts.push(r.progress);
      return `${name} — ` + parts.join(' · ');
    })
    .join('\n');
}

const LEVEL_RE = /(?:level|lvl|lv\.?|επίπεδο)\s*[:#]?\s*(\d{1,4})/i;
const XP_RE = /([\d.,]+)\s*(?:xp|exp)\b/i;

// Καλείται για κάθε μήνυμα από ΑΛΛΟ bot
function trackLevelUp(message) {
  if (!store.config.xpTracking || !message.guild) return;
  const text = [
    message.content,
    ...message.embeds.flatMap((e) => [e.title, e.description, ...(e.fields || []).map((f) => f.name + ' ' + f.value)]),
  ]
    .filter(Boolean)
    .join(' ');
  const level = text.match(LEVEL_RE);
  if (!level) return;
  // Ο χρήστης που ανέβηκε level: το πρώτο mention που δεν είναι bot
  const idMatch = text.match(/<@!?(\d+)>/);
  const user = message.mentions.users.find((u) => !u.bot) || (idMatch && { id: idMatch[1] });
  if (!user) return;
  const xp = text.match(XP_RE);
  store.setXp(message.guild.id, user.id, {
    bot: message.author.username,
    level: Number(level[1]),
    ...(xp ? { xp: Number(xp[1].replace(/[.,]/g, '')) } : {}),
  });
}

// Top 10 του server (MEE6 αν υπάρχει, αλλιώς από τα μηνύματα level-up)
async function leaderboardText(guildId) {
  let rows = [];
  if (store.config.mee6Lookup) {
    try {
      rows = (await mee6Leaderboard(guildId)).slice(0, 10).map((p) => ({ id: p.id, name: p.username, level: p.level, xp: p.xp, bot: 'MEE6' }));
    } catch {}
  }
  if (!rows.length) {
    rows = Object.entries(store.xp[guildId] || {})
      .map(([id, d]) => ({ id, ...d }))
      .sort((a, b) => (b.level - a.level) || ((b.xp || 0) - (a.xp || 0)))
      .slice(0, 10);
  }
  if (!rows.length) return '';
  return rows
    .map((r, i) => `${i + 1}. ${r.name ? r.name : `<@${r.id}>`} — level ${r.level}${r.xp != null ? `, ${r.xp} XP` : ''} (${r.bot})`)
    .join('\n');
}

module.exports = { getXp, formatXp, trackLevelUp, leaderboardText };
