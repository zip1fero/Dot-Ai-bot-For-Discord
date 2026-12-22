// Moderation με φυσική γλώσσα: "@Bot κάνε kick τον @Νίκο", "@Bot mute στο voice τον @Γιώργο"
// Ασφάλεια:
//  - Εκτελεί μόνο αν ο χρήστης που ζητάει έχει το αντίστοιχο δικαίωμα Discord για ΚΑΘΕ ενέργεια.
//  - Ισχύει ο έλεγχος ρόλων (δεν μπορείς σε ίσο/ψηλότερο ρόλο).
//  - Στόχοι μπορούν να είναι ΜΟΝΟ χρήστες που αναφέρονται στο μήνυμα (mention, reply ή ID).
//  - Για kick/ban ζητάει επιβεβαίωση με κουμπί (ρυθμίζεται από το panel).
const {
  PermissionFlagsBits: P,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
} = require('discord.js');
const store = require('./store');
const ai = require('./ai');
const { addWarning, modLog, hierarchyError, NO_PERMS } = require('./moderation');

const S = 'STRING', I = 'INTEGER', B = 'BOOLEAN';
const fn = (name, description, props = {}, required = []) => ({
  name,
  description,
  ...(Object.keys(props).length
    ? { parameters: { type: 'OBJECT', properties: Object.fromEntries(Object.entries(props).map(([k, [type, d]]) => [k, { type, description: d }])), required } }
    : {}),
});
const uid = [S, 'Το ID του χρήστη από τη λίστα'];
const why = [S, 'Ο λόγος'];

const TOOLS = [
  fn('warn', 'Προειδοποίηση σε χρήστη', { user_id: uid, reason: why }, ['user_id']),
  fn('clear_warnings', 'Σβήνει όλες τις προειδοποιήσεις χρήστη', { user_id: uid }, ['user_id']),
  fn('timeout', 'Timeout/mute στο γραπτό chat για Χ λεπτά', { user_id: uid, minutes: [I, 'Λεπτά (1-40320)'], reason: why }, ['user_id', 'minutes']),
  fn('untimeout', 'Βγάζει το timeout', { user_id: uid }, ['user_id']),
  fn('kick', 'Διώχνει χρήστη από τον server', { user_id: uid, reason: why }, ['user_id']),
  fn('ban', 'Ban σε χρήστη', { user_id: uid, reason: why, delete_days: [I, 'Σβήσε μηνύματα Χ ημερών (0-7)'] }, ['user_id']),
  fn('unban', 'Βγάζει το ban', { user_id: uid }, ['user_id']),
  fn('voice_mute', 'Server mute (suppress) στο voice: κλείνει το μικρόφωνο', { user_id: uid, mute: [B, 'true = mute, false = unmute'] }, ['user_id', 'mute']),
  fn('voice_deafen', 'Server deafen στο voice', { user_id: uid, deafen: [B, 'true = deafen, false = undeafen'] }, ['user_id', 'deafen']),
  fn('voice_disconnect', 'Βγάζει χρήστη από το voice κανάλι', { user_id: uid }, ['user_id']),
  fn('voice_move', 'Μετακινεί χρήστη σε άλλο voice κανάλι', { user_id: uid, channel_name: [S, 'Όνομα voice καναλιού'] }, ['user_id', 'channel_name']),
  fn('add_role', 'Δίνει ρόλο σε χρήστη', { user_id: uid, role_name: [S, 'Όνομα ρόλου'] }, ['user_id', 'role_name']),
  fn('remove_role', 'Αφαιρεί ρόλο από χρήστη', { user_id: uid, role_name: [S, 'Όνομα ρόλου'] }, ['user_id', 'role_name']),
  fn('set_nickname', 'Αλλάζει το nickname χρήστη (κενό = επαναφορά)', { user_id: uid, nickname: [S, 'Νέο nickname'] }, ['user_id']),
  fn('purge', 'Σβήνει τα τελευταία μηνύματα του καναλιού', { amount: [I, 'Πόσα (1-100)'], user_id: [S, 'Προαιρετικά: μόνο από αυτόν τον χρήστη'] }, ['amount']),
  fn('slowmode', 'Slowmode στο κανάλι', { seconds: [I, 'Δευτερόλεπτα, 0 = off'] }, ['seconds']),
  fn('lock', 'Κλειδώνει το κανάλι'),
  fn('unlock', 'Ξεκλειδώνει το κανάλι'),
];

const PERM = {
  warn: P.ModerateMembers, clear_warnings: P.ModerateMembers, timeout: P.ModerateMembers, untimeout: P.ModerateMembers,
  kick: P.KickMembers, ban: P.BanMembers, unban: P.BanMembers,
  voice_mute: P.MuteMembers, voice_deafen: P.DeafenMembers, voice_disconnect: P.MoveMembers, voice_move: P.MoveMembers,
  add_role: P.ManageRoles, remove_role: P.ManageRoles, set_nickname: P.ManageNicknames,
  purge: P.ManageMessages, slowmode: P.ManageChannels, lock: P.ManageChannels, unlock: P.ManageChannels,
};
const DANGEROUS = new Set(['kick', 'ban']);
const ANY_MOD_PERM = Object.values(PERM).reduce((a, b) => a | b, 0n);

// Λέξεις που δείχνουν εντολή moderation (για να μη στέλνουμε κάθε ερώτηση από admin στο function calling)
const MOD_WORDS =
  /\b(kick|ban|unban|mute|unmute|deafen|undeafen|suppress|timeout|untimeout|warn|purge|slowmode|lock|unlock|nick|nickname|role|move|disconnect|dc)\b|διώξ|διωξ|πέτα|πετα|μπαν|σίγασ|σιγασ|μιούτ|μιουτ|προειδοπ|σβήσ|σβησ|καθάρισ|καθαρισ|κλείδ|κλειδ|ξεκλείδ|ρόλο|ρολο|μετακίν|μετακιν|αποσύνδ|αποσυνδ|βγάλ|βγαλ|μικρόφων|μικροφων|ψευδώνυμ|ψευδωνυμ|όνομά του|ονομα του/i;

function isModRequest(message) {
  return !!message.member?.permissions.any(ANY_MOD_PERM) && MOD_WORDS.test(message.content);
}

const findRole = (guild, name) => {
  const n = String(name || '').toLowerCase().replace(/^@/, '');
  return guild.roles.cache.find((r) => r.name.toLowerCase() === n) || guild.roles.cache.find((r) => r.name.toLowerCase().includes(n));
};

// Εκτελεί μία ενέργεια. Επιστρέφει κείμενο αποτελέσματος.
async function execute(message, allowedIds, { name, args = {} }) {
  const guild = message.guild;
  const modMember = message.member;
  const modName = message.author.username;
  const reason = args.reason || 'Χωρίς λόγο';

  if (!PERM[name]) return `❓ Άγνωστη ενέργεια ${name}`;
  if (!modMember.permissions.has(PERM[name])) return `⛔ Δεν έχεις δικαίωμα για **${name}**.`;

  let user, target;
  if (args.user_id) {
    if (!allowedIds.has(String(args.user_id))) return `⛔ Κάνε mention τον χρήστη για **${name}** (δεν τον βρήκα στο μήνυμα).`;
    user = await message.client.users.fetch(String(args.user_id)).catch(() => null);
    if (!user) return '❓ Δεν βρήκα αυτόν τον χρήστη.';
    target = await guild.members.fetch(user.id).catch(() => null);
    if (target && name !== 'unban') {
      const err = hierarchyError(modMember, target, guild);
      if (err) return `⛔ ${user.username}: ${err}`;
    }
  }
  const needMember = () => (target ? null : `❓ Ο/Η ${user?.username || 'χρήστης'} δεν είναι στον server.`);
  const inVoice = () => (target?.voice?.channel ? null : `❓ Ο/Η ${user.username} δεν είναι σε voice κανάλι.`);

  try {
    switch (name) {
      case 'warn': {
        const n = await addWarning(guild, user, reason, modName);
        user.send(`⚠️ Πήρες προειδοποίηση στο **${guild.name}**: ${reason}`).catch(() => {});
        return `⚠️ ${user} πήρε προειδοποίηση (#${n}). Λόγος: ${reason}`;
      }
      case 'clear_warnings': {
        if (store.warnings[guild.id]) delete store.warnings[guild.id][user.id];
        store.saveWarnings();
        return `🧹 Σβήστηκαν οι προειδοποιήσεις του ${user.username}.`;
      }
      case 'timeout': {
        if (needMember()) return needMember();
        if (!target.moderatable) return NO_PERMS;
        const mins = Math.min(Math.max(Number(args.minutes) || 10, 1), 40320);
        await target.timeout(mins * 60_000, `${reason} (από ${modName})`);
        await modLog(guild, { title: `🔇 Timeout ${mins}'`, user, mod: modName, reason });
        return `🔇 ${user} πήρε timeout για ${mins} λεπτά.`;
      }
      case 'untimeout': {
        if (needMember()) return needMember();
        if (!target.moderatable) return NO_PERMS;
        await target.timeout(null);
        return `🔊 Βγήκε το timeout από ${user}.`;
      }
      case 'kick': {
        if (needMember()) return needMember();
        if (!target.kickable) return NO_PERMS;
        await user.send(`👢 Σε έβγαλαν από το **${guild.name}**. Λόγος: ${reason}`).catch(() => {});
        await target.kick(`${reason} (από ${modName})`);
        await modLog(guild, { title: '👢 Kick', user, mod: modName, reason });
        return `👢 Ο/Η **${user.username}** βγήκε από τον server.`;
      }
      case 'ban': {
        if (target && !target.bannable) return NO_PERMS;
        if (target) await user.send(`🔨 Πήρες ban από το **${guild.name}**. Λόγος: ${reason}`).catch(() => {});
        const days = Math.min(Math.max(Number(args.delete_days) || 0, 0), 7);
        await guild.bans.create(user.id, { reason: `${reason} (από ${modName})`, deleteMessageSeconds: days * 86400 });
        await modLog(guild, { title: '🔨 Ban', user, mod: modName, reason });
        return `🔨 Ο/Η **${user.username}** πήρε ban.`;
      }
      case 'unban': {
        await guild.bans.remove(user.id, `Από ${modName}`);
        await modLog(guild, { title: '✅ Unban', color: 0x3ba55d, user, mod: modName });
        return `✅ Βγήκε το ban από ${user.username}.`;
      }
      case 'voice_mute': {
        if (needMember() || inVoice()) return needMember() || inVoice();
        await target.voice.setMute(!!args.mute, `Από ${modName}`);
        await modLog(guild, { title: args.mute ? '🎙️ Voice mute' : '🎙️ Voice unmute', color: 0x5865f2, user, mod: modName });
        return args.mute ? `🎙️🚫 Έκλεισα το μικρόφωνο του ${user}.` : `🎙️ Άνοιξα το μικρόφωνο του ${user}.`;
      }
      case 'voice_deafen': {
        if (needMember() || inVoice()) return needMember() || inVoice();
        await target.voice.setDeaf(!!args.deafen, `Από ${modName}`);
        return args.deafen ? `🔇 Deafen στον ${user}.` : `🔈 Undeafen στον ${user}.`;
      }
      case 'voice_disconnect': {
        if (needMember() || inVoice()) return needMember() || inVoice();
        await target.voice.disconnect(`Από ${modName}`);
        return `📴 Ο/Η ${user} βγήκε από το voice.`;
      }
      case 'voice_move': {
        if (needMember() || inVoice()) return needMember() || inVoice();
        const n = String(args.channel_name || '').toLowerCase();
        const ch = guild.channels.cache.find(
          (c) => (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) && c.name.toLowerCase().includes(n)
        );
        if (!ch) return `❓ Δεν βρήκα voice κανάλι "${args.channel_name}".`;
        await target.voice.setChannel(ch, `Από ${modName}`);
        return `➡️ Μετακίνησα τον ${user} στο **${ch.name}**.`;
      }
      case 'add_role':
      case 'remove_role': {
        if (needMember()) return needMember();
        const role = findRole(guild, args.role_name);
        if (!role) return `❓ Δεν βρήκα ρόλο "${args.role_name}".`;
        if (modMember.id !== guild.ownerId && role.position >= modMember.roles.highest.position)
          return `⛔ Ο ρόλος **${role.name}** είναι ίσος ή ψηλότερος από τον δικό σου.`;
        if (!role.editable) return `⛔ Ο ρόλος **${role.name}** είναι πάνω από τον ρόλο του bot.`;
        if (name === 'add_role') await target.roles.add(role, `Από ${modName}`);
        else await target.roles.remove(role, `Από ${modName}`);
        return name === 'add_role' ? `➕ Έδωσα τον ρόλο **${role.name}** στον ${user}.` : `➖ Αφαίρεσα τον ρόλο **${role.name}** από τον ${user}.`;
      }
      case 'set_nickname': {
        if (needMember()) return needMember();
        if (!target.manageable) return NO_PERMS;
        await target.setNickname(args.nickname ? String(args.nickname).slice(0, 32) : null, `Από ${modName}`);
        return args.nickname ? `✏️ Νέο nickname για ${user}: **${args.nickname}**` : `✏️ Επαναφορά nickname για ${user}.`;
      }
      case 'purge': {
        const amount = Math.min(Math.max(Number(args.amount) || 1, 1), 100);
        let msgs = await message.channel.messages.fetch({ limit: 100, before: message.id });
        if (user) msgs = msgs.filter((m) => m.author.id === user.id);
        const deleted = await message.channel.bulkDelete([...msgs.values()].slice(0, amount), true);
        await modLog(guild, { title: '🗑️ Purge', color: 0x5865f2, mod: modName, extra: `${deleted.size} μηνύματα στο ${message.channel}` });
        return `🗑️ Σβήστηκαν ${deleted.size} μηνύματα.`;
      }
      case 'slowmode': {
        const sec = Math.min(Math.max(Number(args.seconds) || 0, 0), 21600);
        await message.channel.setRateLimitPerUser(sec, `Από ${modName}`);
        return sec ? `🐢 Slowmode: ${sec} δευτερόλεπτα.` : '🐇 Το slowmode έκλεισε.';
      }
      case 'lock':
      case 'unlock': {
        await message.channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: name === 'lock' ? false : null });
        await modLog(guild, { title: name === 'lock' ? '🔒 Κλείδωμα' : '🔓 Ξεκλείδωμα', color: 0x5865f2, mod: modName, extra: `${message.channel}` });
        return name === 'lock' ? '🔒 Το κανάλι κλειδώθηκε.' : '🔓 Το κανάλι ξεκλειδώθηκε.';
      }
    }
  } catch (e) {
    console.error('[ai-mod]', e);
    return e.code === 50013 ? NO_PERMS : `❌ ${name}: ${e.message}`;
  }
}

const describe = (c, names) => {
  const who = c.args?.user_id ? names.get(String(c.args.user_id)) || c.args.user_id : '';
  const extra = c.args?.minutes ? ` ${c.args.minutes}'` : c.args?.role_name ? ` (${c.args.role_name})` : '';
  return `**${c.name}**${who ? ` → ${who}` : ''}${extra}${c.args?.reason ? ` — ${c.args.reason}` : ''}`;
};

// Κύρια ροή: επιστρέφει true αν το μήνυμα χειρίστηκε ως εντολή moderation
async function handle(message, cleanText) {
  if (!message.guild || !store.guild(message.guild.id).aiModeration || !isModRequest(message)) return false;

  // Επιτρεπτοί στόχοι: mentions, ο συντάκτης του μηνύματος στο οποίο κάνει reply, IDs στο κείμενο
  const people = new Map();
  for (const u of message.mentions.users.values()) if (u.id !== message.client.user.id) people.set(u.id, u.displayName || u.username);
  if (message.reference?.messageId) {
    const ref = await message.fetchReference().catch(() => null);
    if (ref && ref.author.id !== message.client.user.id) people.set(ref.author.id, `${ref.author.displayName || ref.author.username} (στο μήνυμα που κάνει reply)`);
  }
  for (const id of message.content.match(/\b\d{17,20}\b/g) || []) if (!people.has(id)) people.set(id, `ID ${id}`);

  await message.channel.sendTyping();
  const { calls, text } = await ai.planActions({
    question: `${message.author.username}: ${cleanText}`,
    people: [...people].map(([id, name]) => ({ id, name })),
    roles: message.guild.roles.cache.filter((r) => r.id !== message.guild.id && !r.managed).map((r) => r.name).slice(0, 60),
    voiceChannels: message.guild.channels.cache
      .filter((c) => c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice)
      .map((c) => c.name)
      .slice(0, 40),
    tools: TOOLS,
  });

  if (!calls.length) {
    await message.reply(text || 'Δεν κατάλαβα τι να κάνω. Κάνε mention τον χρήστη και πες μου την ενέργεια.');
    return true;
  }

  const allowedIds = new Set(people.keys());
  const names = new Map([...people].map(([id, n]) => [id, n.replace(/ \(.*\)$/, '')]));
  const calls10 = calls.slice(0, 10);

  // Επιβεβαίωση για kick/ban
  if (store.guild(message.guild.id).confirmDangerous && calls10.some((c) => DANGEROUS.has(c.name))) {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('yes').setLabel('Ναι, κάν\' το').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('no').setLabel('Άκυρο').setStyle(ButtonStyle.Secondary)
    );
    const prompt = await message.reply({
      content: `Να εκτελέσω;\n${calls10.map((c) => '• ' + describe(c, names)).join('\n')}`,
      components: [row],
    });
    const click = await prompt
      .awaitMessageComponent({ filter: (i) => i.user.id === message.author.id, time: 30_000 })
      .catch(() => null);
    if (!click || click.customId === 'no') {
      await prompt.edit({ content: click ? '❌ Ακυρώθηκε.' : '⌛ Έληξε ο χρόνος, δεν έκανα τίποτα.', components: [] });
      return true;
    }
    await click.update({ content: '⏳ Εκτελώ...', components: [] });
    const results = [];
    for (const c of calls10) results.push(await execute(message, allowedIds, c));
    await prompt.edit(results.join('\n').slice(0, 1990));
    return true;
  }

  const results = [];
  for (const c of calls10) results.push(await execute(message, allowedIds, c));
  await message.reply({ content: results.join('\n').slice(0, 1990), allowedMentions: { parse: [] } });
  return true;
}

module.exports = { handle, TOOLS };
