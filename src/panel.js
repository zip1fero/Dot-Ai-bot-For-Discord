// Admin panel: http://localhost:PANEL_PORT — login με Discord, μπαίνει μόνο ο owner
const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const path = require('path');
const store = require('./store');
const ai = require('./ai');
const { ChannelType, GatewayIntentBits } = require('discord.js');
const lfg = require('./lfg');

function startPanel(client) {
  const app = express();
  const port = Number(process.env.PANEL_PORT || 3000);
  const redirectUri = `http://localhost:${port}/callback`;

  app.use(express.json());
  app.use(
    session({
      secret: crypto.randomBytes(32).toString('hex'),
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600 * 1000 },
    })
  );

  // ---------- Login με Discord ----------
  app.get('/login', (req, res) => {
    const state = crypto.randomBytes(16).toString('hex');
    req.session.state = state;
    const url = new URL('https://discord.com/oauth2/authorize');
    url.search = new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID,
      response_type: 'code',
      scope: 'identify',
      redirect_uri: redirectUri,
      state,
    });
    res.redirect(url.toString());
  });

  app.get('/callback', async (req, res) => {
    try {
      if (!req.query.code || req.query.state !== req.session.state) throw new Error('Λάθος state');
      const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: process.env.DISCORD_CLIENT_ID,
          client_secret: process.env.DISCORD_CLIENT_SECRET,
          grant_type: 'authorization_code',
          code: req.query.code,
          redirect_uri: redirectUri,
        }),
      });
      const token = await tokenRes.json();
      if (!token.access_token) throw new Error(token.error_description || 'Αποτυχία login');
      const me = await (
        await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } })
      ).json();
      if (me.id !== client.ownerId) {
        return res.status(403).send(page('⛔ Δεν έχεις πρόσβαση', `Ο λογαριασμός <b>${escape(me.username)}</b> δεν είναι ο owner του bot.`));
      }
      req.session.regenerate(() => {
        req.session.user = { id: me.id, username: me.username, avatar: me.avatar };
        res.redirect('/');
      });
    } catch (e) {
      res.status(400).send(page('Σφάλμα login', escape(e.message) + '<br><br><a href="/login">Δοκίμασε ξανά</a>'));
    }
  });

  app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

  // ---------- Προστασία ----------
  function requireOwner(req, res, next) {
    if (req.session.user && req.session.user.id === client.ownerId) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'unauthorized' });
    return res.send(
      page('Admin Panel', 'Μόνο ο owner του bot μπορεί να μπει.</p><a class="btn" href="/login">Σύνδεση με Discord</a><p style="margin:0">')
    );
  }
  app.use(requireOwner);

  app.use(express.static(path.join(__dirname, 'public')));

  // ---------- API ----------
  app.get('/api/me', (req, res) => res.json({ ...req.session.user, bot: client.user?.tag, botAvatar: client.user?.displayAvatarURL() }));

  app.get('/api/config', (req, res) => res.json(store.config));
  app.post('/api/config', (req, res) => {
    const allowedKeys = [
      'enabled', 'model', 'language', 'personality', 'webSearch', 'historyLength',
      'dailyLimit', 'allowedChannels', 'blockedUsers', 'commands', 'xpTracking', 'mee6Lookup',
    ];
    const patch = Object.fromEntries(Object.entries(req.body).filter(([k]) => allowedKeys.includes(k)));
    res.json(store.saveConfig(patch));
  });

  // ---------- Ρυθμίσεις ανά server ----------
  const knownGuild = (req, res, next) =>
    client.guilds.cache.has(req.params.guild) ? next() : res.status(404).json({ error: 'Το bot δεν είναι σε αυτόν τον server.' });
  app.get('/api/guild/:guild/config', knownGuild, (req, res) => res.json(store.guild(req.params.guild)));
  app.post('/api/guild/:guild/config', knownGuild, (req, res) => res.json(store.saveGuild(req.params.guild, req.body)));

  app.get('/api/models', async (req, res) => {
    try {
      res.json(await ai.listModels());
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/guilds', (req, res) => {
    res.json(
      client.guilds.cache.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.iconURL({ size: 64 }) || '',
        members: g.memberCount,
        channels: g.channels.cache
          .filter((c) => c.isTextBased() && !c.isThread() && !c.isVoiceBased())
          .sort((a, b) => a.rawPosition - b.rawPosition)
          .map((c) => ({ id: c.id, name: c.name })),
        categories: g.channels.cache
          .filter((c) => c.type === ChannelType.GuildCategory)
          .sort((a, b) => a.rawPosition - b.rawPosition)
          .map((c) => ({ id: c.id, name: c.name })),
        voiceChannels: g.channels.cache
          .filter((c) => c.type === ChannelType.GuildVoice)
          .sort((a, b) => a.rawPosition - b.rawPosition)
          .map((c) => ({ id: c.id, name: c.name, parent: c.parent?.name || '' })),
        roles: g.roles.cache
          .filter((r) => r.id !== g.id && !r.managed)
          .sort((a, b) => b.position - a.position)
          .map((r) => ({ id: r.id, name: r.name })),
      }))
    );
  });

  // ---------- Προειδοποιήσεις ----------
  app.get('/api/warnings', async (req, res) => {
    const out = [];
    for (const [guildId, users] of Object.entries(store.warnings)) {
      const guild = client.guilds.cache.get(guildId);
      for (const [userId, list] of Object.entries(users)) {
        if (!list.length) continue;
        const member = await guild?.members.fetch(userId).catch(() => null);
        out.push({ guildId, guild: guild?.name || guildId, userId, user: member?.displayName || userId, warnings: list });
      }
    }
    res.json(out.sort((a, b) => b.warnings.length - a.warnings.length));
  });
  app.delete('/api/warnings/:guild/:user/:id', (req, res) => {
    const list = store.warnings[req.params.guild]?.[req.params.user];
    if (list) {
      store.warnings[req.params.guild][req.params.user] =
        req.params.id === 'all' ? [] : list.filter((w) => w.id !== req.params.id);
      store.saveWarnings();
    }
    res.json({ ok: true });
  });

  app.get('/api/notes', (req, res) => res.json(store.notes));
  app.post('/api/notes', (req, res) => {
    const { game = '', name = '', text = '' } = req.body;
    if (!name.trim() || !text.trim()) return res.status(400).json({ error: 'Χρειάζεται όνομα και κείμενο' });
    const note = { id: crypto.randomUUID(), game: game.trim(), name: name.trim(), text: text.trim() };
    store.notes.push(note);
    store.saveNotes();
    res.json(note);
  });
  app.delete('/api/notes/:id', (req, res) => {
    store.notes = store.notes.filter((n) => n.id !== req.params.id);
    store.saveNotes();
    res.json({ ok: true });
  });

  // ---------- LFG ----------
  async function ownerCard() {
    const u = await client.users.fetch(client.ownerId).catch(() => null);
    return { name: u?.displayName || u?.username || 'Host', avatar: u?.displayAvatarURL({ size: 256 }) || '' };
  }
  app.get('/api/lfg/defaults', (req, res) => res.json(store.defaults.lfg));
  app.post('/api/lfg/preview', async (req, res) => {
    try {
      const state = lfg.STATES.includes(req.body.state) ? req.body.state : 'open';
      res.json(lfg.preview(state, store.mergeLfg(req.body.lfg || {}), await ownerCard()));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.post('/api/guild/:guild/lfg/test', knownGuild, async (req, res) => {
    try {
      const state = lfg.STATES.includes(req.body.state) ? req.body.state : 'open';
      await lfg.sendTest(client, req.params.guild, state, await ownerCard(), client.ownerId);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.get('/api/lfg/active', (req, res) => {
    res.json(
      Object.entries(store.lfg).map(([voiceId, p]) => {
        const voice = client.channels.cache.get(voiceId);
        return {
          voice: voice?.name || p.voiceName,
          guild: client.guilds.cache.get(p.guildId)?.name || '',
          guildId: p.guildId,
          host: p.host?.name,
          game: p.game?.name || '',
          players: voice ? voice.members.filter((m) => !m.user.bot).size : 0,
          size: p.size,
          created: p.created,
        };
      })
    );
  });

  app.get('/api/logs', (req, res) => res.json(store.logs.slice(0, 200)));
  app.get('/api/stats', (req, res) =>
    res.json({
      ...store.stats,
      dailyLimit: store.config.dailyLimit,
      guilds: client.guilds.cache.size,
      ping: client.ws.ping,
      presence: client.options.intents.has(GatewayIntentBits.GuildPresences),
    })
  );

  app.get('/api/xp', async (req, res) => {
    const out = [];
    for (const [guildId, users] of Object.entries(store.xp)) {
      const guild = client.guilds.cache.get(guildId);
      for (const [userId, d] of Object.entries(users)) {
        const member = await guild?.members.fetch(userId).catch(() => null);
        out.push({ guild: guild?.name || guildId, user: member?.displayName || userId, ...d });
      }
    }
    res.json(out.sort((a, b) => b.level - a.level));
  });

  // Μόνο από αυτόν τον υπολογιστή (127.0.0.1)
  app.listen(port, '127.0.0.1', () => console.log(`🔧 Admin panel: http://localhost:${port}`));
}

function escape(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function page(title, body) {
  return `<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}body{display:grid;place-items:center;min-height:100vh;margin:0;font:15px/1.5 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#e9ebf2;
background:#0b0d13 radial-gradient(900px 500px at 80% -10%,rgba(124,108,255,.22),transparent 60%) fixed}
.box{width:min(420px,92vw);background:rgba(255,255,255,.04);backdrop-filter:blur(14px);padding:44px 36px;border-radius:22px;text-align:center;
border:1px solid rgba(255,255,255,.09);box-shadow:0 30px 80px rgba(0,0,0,.5);animation:in .6s cubic-bezier(.2,.8,.2,1)}
@keyframes in{from{opacity:0;transform:translateY(14px) scale(.98)}}
.logo{width:64px;height:64px;margin:0 auto 18px;border-radius:20px;display:grid;place-items:center;font-size:30px;background:linear-gradient(135deg,#7c6cff,#4fb3ff);box-shadow:0 12px 30px rgba(124,108,255,.4)}
h1{margin:0 0 8px;font-size:22px}p{color:#8a90a6;margin:0 0 26px}
.btn{display:inline-flex;align-items:center;gap:10px;background:#5865f2;color:#fff;padding:13px 24px;border-radius:12px;text-decoration:none;font-weight:600;
box-shadow:0 10px 26px rgba(88,101,242,.4);transition:transform .2s,box-shadow .2s}.btn:hover{transform:translateY(-2px);box-shadow:0 14px 34px rgba(88,101,242,.5)}
a{color:#8ea1ff}
</style></head><body><div class="box"><div class="logo">🤖</div><h1>${title}</h1><p>${body}</p></div></body></html>`;
}

module.exports = startPanel;
