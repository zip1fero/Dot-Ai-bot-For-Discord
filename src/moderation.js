// Moderation: slash commands + automod + mod log
const {
  SlashCommandBuilder,
  PermissionFlagsBits: P,
  MessageFlags,
  EmbedBuilder,
  InteractionContextType,
} = require('discord.js');
const crypto = require('crypto');
const store = require('./store');

// ---------- Commands ----------
// setDefaultMemberPermissions: το Discord δείχνει το command μόνο σε όσους έχουν αυτό το δικαίωμα
const userOpt = (o) => o.setName('χρήστης').setDescription('Ποιος;').setRequired(true);
const reasonOpt = (o) => o.setName('λόγος').setDescription('Γιατί;');

const defs = [
  new SlashCommandBuilder().setName('warn').setDescription('Προειδοποίηση σε χρήστη')
    .setDefaultMemberPermissions(P.ModerateMembers).addUserOption(userOpt).addStringOption(reasonOpt),
  new SlashCommandBuilder().setName('warnings').setDescription('Δες τις προειδοποιήσεις ενός χρήστη')
    .setDefaultMemberPermissions(P.ModerateMembers).addUserOption(userOpt),
  new SlashCommandBuilder().setName('clearwarns').setDescription('Σβήσε όλες τις προειδοποιήσεις ενός χρήστη')
    .setDefaultMemberPermissions(P.ModerateMembers).addUserOption(userOpt),
  new SlashCommandBuilder().setName('timeout').setDescription('Mute (timeout) σε χρήστη')
    .setDefaultMemberPermissions(P.ModerateMembers).addUserOption(userOpt)
    .addIntegerOption((o) => o.setName('λεπτά').setDescription('Για πόσα λεπτά; (max 40320 = 28 μέρες)').setRequired(true).setMinValue(1).setMaxValue(40320))
    .addStringOption(reasonOpt),
  new SlashCommandBuilder().setName('untimeout').setDescription('Βγάλε το timeout από χρήστη')
    .setDefaultMemberPermissions(P.ModerateMembers).addUserOption(userOpt),
  new SlashCommandBuilder().setName('kick').setDescription('Διώξε χρήστη από τον server')
    .setDefaultMemberPermissions(P.KickMembers).addUserOption(userOpt).addStringOption(reasonOpt),
  new SlashCommandBuilder().setName('ban').setDescription('Ban σε χρήστη')
    .setDefaultMemberPermissions(P.BanMembers).addUserOption(userOpt).addStringOption(reasonOpt)
    .addIntegerOption((o) => o.setName('σβήσε_μηνύματα').setDescription('Σβήσε τα μηνύματά του από τις τελευταίες Χ μέρες (0-7)').setMinValue(0).setMaxValue(7)),
  new SlashCommandBuilder().setName('unban').setDescription('Βγάλε το ban από χρήστη')
    .setDefaultMemberPermissions(P.BanMembers)
    .addStringOption((o) => o.setName('id').setDescription('Το User ID του').setRequired(true)),
  new SlashCommandBuilder().setName('purge').setDescription('Σβήσε μηνύματα από το κανάλι')
    .setDefaultMemberPermissions(P.ManageMessages)
    .addIntegerOption((o) => o.setName('πλήθος').setDescription('Πόσα; (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName('χρήστης').setDescription('Μόνο από αυτόν τον χρήστη')),
  new SlashCommandBuilder().setName('slowmode').setDescription('Slowmode στο κανάλι')
    .setDefaultMemberPermissions(P.ManageChannels)
    .addIntegerOption((o) => o.setName('δευτερόλεπτα').setDescription('0 = κλείσιμο').setRequired(true).setMinValue(0).setMaxValue(21600)),
  new SlashCommandBuilder().setName('lock').setDescription('Κλείδωσε το κανάλι (κανείς δεν γράφει)')
    .setDefaultMemberPermissions(P.ManageChannels),
  new SlashCommandBuilder().setName('unlock').setDescription('Ξεκλείδωσε το κανάλι')
    .setDefaultMemberPermissions(P.ManageChannels),
].map((c) => c.setContexts(InteractionContextType.Guild).toJSON());

const names = new Set(defs.map((d) => d.name));

// ---------- Βοηθητικά ----------
async function modLog(guild, { title, color = 0xed4245, user, mod, reason, extra }) {
  const channel = guild.channels.cache.get(store.guild(guild.id).modLogChannel);
  if (!channel) return;
  const embed = new EmbedBuilder().setTitle(title).setColor(color).setTimestamp();
  if (user) embed.addFields({ name: 'Χρήστης', value: `<@${user.id}> (${user.username || user.id})`, inline: true });
  if (mod) embed.addFields({ name: 'Από', value: mod, inline: true });
  if (reason) embed.addFields({ name: 'Λόγος', value: reason.slice(0, 1000) });
  if (extra) embed.setDescription(extra);
  await channel.send({ embeds: [embed] }).catch(() => {});
}

async function addWarning(guild, user, reason, modName) {
  const list = ((store.warnings[guild.id] ??= {})[user.id] ??= []);
  list.push({ id: crypto.randomUUID().slice(0, 8), reason, mod: modName, time: new Date().toISOString() });
  store.saveWarnings();
  await modLog(guild, { title: `⚠️ Προειδοποίηση #${list.length}`, color: 0xfaa61a, user, mod: modName, reason });

  const a = store.guild(guild.id).automod;
  if (a.warnThreshold > 0 && list.length >= a.warnThreshold && list.length % a.warnThreshold === 0) {
    const member = await guild.members.fetch(user.id).catch(() => null);
    if (member?.moderatable) {
      await member.timeout(a.timeoutMinutes * 60_000, `${list.length} προειδοποιήσεις`).catch(() => {});
      await modLog(guild, {
        title: `🔇 Αυτόματο timeout ${a.timeoutMinutes}'`,
        user,
        mod: 'Automod',
        reason: `Έφτασε τις ${list.length} προειδοποιήσεις`,
      });
    }
  }
  return list.length;
}

// Μπορεί ο moderator να κάνει κάτι σε αυτόν τον χρήστη;
function hierarchyError(mod, target, guild) {
  if (target.id === mod.id) return 'Δεν μπορείς να το κάνεις στον εαυτό σου.';
  if (target.id === guild.ownerId) return 'Δεν μπορείς να το κάνεις στον owner του server.';
  if (target.id === guild.members.me.id) return 'Σε μένα; Όχι 😅';
  if (mod.id !== guild.ownerId && target.roles.highest.position >= mod.roles.highest.position)
    return 'Ο χρήστης έχει ίσο ή ψηλότερο ρόλο από σένα.';
  return null;
}

const NO_PERMS = '❌ Δεν έχω δικαίωμα να το κάνω. Ο ρόλος του bot πρέπει να είναι **πάνω** από τον ρόλο του χρήστη και να έχει τα δικαιώματα moderation.';

// ---------- Χειρισμός commands ----------
async function handle(i) {
  const eph = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  if (!i.guild) return eph('Μόνο μέσα σε server.');

  const name = i.commandName;
  const user = i.options.getUser('χρήστης');
  const reason = i.options.getString('λόγος') || 'Χωρίς λόγο';
  const modName = i.user.username;
  const target = user ? await i.guild.members.fetch(user.id).catch(() => null) : null;

  if (['warn', 'timeout', 'untimeout', 'kick', 'ban'].includes(name) && target) {
    const err = hierarchyError(i.member, target, i.guild);
    if (err) return eph(err);
  }

  try {
    switch (name) {
      case 'warn': {
        const count = await addWarning(i.guild, user, reason, modName);
        user.send(`⚠️ Πήρες προειδοποίηση στο **${i.guild.name}**: ${reason}`).catch(() => {});
        return i.reply(`⚠️ ${user} πήρε προειδοποίηση (#${count}). Λόγος: ${reason}`);
      }
      case 'warnings': {
        const list = store.warnings[i.guild.id]?.[user.id] || [];
        if (!list.length) return eph(`Ο/Η ${user.username} δεν έχει προειδοποιήσεις. ✅`);
        const text = list
          .map((w, n) => `**${n + 1}.** ${w.reason} — ${w.mod}, <t:${Math.floor(new Date(w.time) / 1000)}:R>`)
          .join('\n');
        return eph(`**Προειδοποιήσεις του ${user.username} (${list.length}):**\n${text}`.slice(0, 1990));
      }
      case 'clearwarns': {
        if (store.warnings[i.guild.id]) delete store.warnings[i.guild.id][user.id];
        store.saveWarnings();
        await modLog(i.guild, { title: '🧹 Σβήστηκαν οι προειδοποιήσεις', color: 0x3ba55d, user, mod: modName });
        return eph(`🧹 Σβήστηκαν οι προειδοποιήσεις του ${user.username}.`);
      }
      case 'timeout': {
        if (!target) return eph('Ο χρήστης δεν είναι στον server.');
        if (!target.moderatable) return eph(NO_PERMS);
        const mins = i.options.getInteger('λεπτά');
        await target.timeout(mins * 60_000, `${reason} (από ${modName})`);
        await modLog(i.guild, { title: `🔇 Timeout ${mins}'`, user, mod: modName, reason });
        return i.reply(`🔇 ${user} πήρε timeout για ${mins} λεπτά. Λόγος: ${reason}`);
      }
      case 'untimeout': {
        if (!target) return eph('Ο χρήστης δεν είναι στον server.');
        if (!target.moderatable) return eph(NO_PERMS);
        await target.timeout(null, `Από ${modName}`);
        await modLog(i.guild, { title: '🔊 Βγήκε το timeout', color: 0x3ba55d, user, mod: modName });
        return i.reply(`🔊 Βγήκε το timeout από ${user}.`);
      }
      case 'kick': {
        if (!target) return eph('Ο χρήστης δεν είναι στον server.');
        if (!target.kickable) return eph(NO_PERMS);
        await user.send(`👢 Σε έβγαλαν από το **${i.guild.name}**. Λόγος: ${reason}`).catch(() => {});
        await target.kick(`${reason} (από ${modName})`);
        await modLog(i.guild, { title: '👢 Kick', user, mod: modName, reason });
        return i.reply(`👢 Ο/Η **${user.username}** βγήκε από τον server. Λόγος: ${reason}`);
      }
      case 'ban': {
        if (target && !target.bannable) return eph(NO_PERMS);
        const days = i.options.getInteger('σβήσε_μηνύματα') || 0;
        if (target) await user.send(`🔨 Πήρες ban από το **${i.guild.name}**. Λόγος: ${reason}`).catch(() => {});
        await i.guild.bans.create(user.id, { reason: `${reason} (από ${modName})`, deleteMessageSeconds: days * 86400 });
        await modLog(i.guild, { title: '🔨 Ban', user, mod: modName, reason });
        return i.reply(`🔨 Ο/Η **${user.username}** πήρε ban. Λόγος: ${reason}`);
      }
      case 'unban': {
        const id = i.options.getString('id').replace(/\D/g, '');
        await i.guild.bans.remove(id, `Από ${modName}`);
        await modLog(i.guild, { title: '✅ Unban', color: 0x3ba55d, user: { id }, mod: modName });
        return i.reply(`✅ Βγήκε το ban από <@${id}>.`);
      }
      case 'purge': {
        const amount = i.options.getInteger('πλήθος');
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        let msgs = await i.channel.messages.fetch({ limit: 100 });
        if (user) msgs = msgs.filter((m) => m.author.id === user.id);
        const deleted = await i.channel.bulkDelete([...msgs.values()].slice(0, amount), true);
        await modLog(i.guild, {
          title: '🗑️ Purge',
          color: 0x5865f2,
          mod: modName,
          extra: `Σβήστηκαν ${deleted.size} μηνύματα στο ${i.channel}${user ? ` από τον ${user}` : ''}.`,
        });
        return i.editReply(
          `🗑️ Σβήστηκαν ${deleted.size} μηνύματα.` +
            (deleted.size < amount ? '\n-# Το Discord δεν επιτρέπει μαζικό σβήσιμο μηνυμάτων παλαιότερων των 14 ημερών.' : '')
        );
      }
      case 'slowmode': {
        const sec = i.options.getInteger('δευτερόλεπτα');
        await i.channel.setRateLimitPerUser(sec, `Από ${modName}`);
        return i.reply(sec ? `🐢 Slowmode: ${sec} δευτερόλεπτα.` : '🐇 Το slowmode έκλεισε.');
      }
      case 'lock':
      case 'unlock': {
        const lock = name === 'lock';
        await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: lock ? false : null });
        await modLog(i.guild, { title: lock ? '🔒 Κλείδωμα καναλιού' : '🔓 Ξεκλείδωμα καναλιού', color: 0x5865f2, mod: modName, extra: `${i.channel}` });
        return i.reply(lock ? '🔒 Το κανάλι κλειδώθηκε.' : '🔓 Το κανάλι ξεκλειδώθηκε.');
      }
    }
  } catch (e) {
    console.error('[mod]', e);
    const msg = e.code === 50013 ? NO_PERMS : `❌ Σφάλμα: ${e.message}`;
    return i.deferred || i.replied ? i.editReply(msg) : eph(msg);
  }
}

// ---------- Automod ----------
const recent = new Map(); // guildId:userId -> [timestamps]
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Επιστρέφει true αν το μήνυμα σβήστηκε
async function automod(message) {
  if (!message.guild || !message.member) return false;
  const a = store.guild(message.guild.id).automod;
  if (!a.enabled) return false;
  // Οι moderators και οι εξαιρεμένοι ρόλοι δεν ελέγχονται
  if (message.member.permissions.has(P.ManageMessages)) return false;
  if (a.exemptRoles.some((r) => message.member.roles.cache.has(r))) return false;

  const text = message.content.toLowerCase();
  let reason = null;

  const badWord = a.badWords.find(
    (w) => w && new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w.toLowerCase())}($|[^\\p{L}\\p{N}])`, 'u').test(text)
  );
  if (badWord) reason = 'Απαγορευμένη λέξη';
  else if (a.blockInvites && /(discord\.gg|discord(app)?\.com\/invite)\/\S+/i.test(text)) reason = 'Invite για άλλο server';
  else if (a.blockLinks && /https?:\/\/\S+/i.test(text)) reason = 'Links';
  else if (a.maxMentions > 0 && message.mentions.users.size + message.mentions.roles.size > a.maxMentions)
    reason = 'Πολλά mentions';
  else if (a.spamCount > 0) {
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const times = (recent.get(key) || []).filter((t) => now - t < a.spamSeconds * 1000);
    times.push(now);
    recent.set(key, times);
    if (times.length > a.spamCount) {
      reason = 'Spam';
      recent.set(key, []);
    }
  }
  if (!reason) return false;

  await message.delete().catch(() => {});
  const count = await addWarning(message.guild, message.author, `[Automod] ${reason}`, 'Automod');
  const limit = a.warnThreshold > 0 ? `/${a.warnThreshold}` : '';
  const note = await message.channel
    .send(`⚠️ ${message.author}, δεν επιτρέπεται: **${reason}**. (Προειδοποίηση ${count}${limit})`)
    .catch(() => null);
  if (note) setTimeout(() => note.delete().catch(() => {}), 8000);
  return true;
}

module.exports = { defs, names, handle, automod, addWarning, modLog, hierarchyError, NO_PERMS };
