/**
 * EsportBettingBot Onboarding Worker
 * 3-page flow → Supabase dual-write → Resend confirmation email
 *
 * Routes:
 *   GET  /                     → Page 1 (nickname/email + bot name choice)
 *   POST /api/step1          → validate + save session → redirect Page 2
 *   GET  /page2              → Page 2 (Twitch community + OAuth)
 *   GET  /auth/twitch        → redirect to Twitch OAuth
 *   GET  /auth/twitch/callback → OAuth callback → save tokens → redirect Page 3
 *   GET  /page3              → Page 3 (character, server, pool, wiki approval)
 *   POST /api/complete       → final validation → dual DB write → email → success page
 *   GET  /success            → success page
 */

import { createClient } from "@supabase/supabase-js";

/* ============================================================
   HTML PAGES
   ============================================================ */

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Segoe UI', system-ui, sans-serif;
    background: #0d1117; color: #e6edf3;
    min-height: 100vh; display: flex; align-items: center; justify-content: center;
    padding: 20px;
  }
  .card {
    background: #161b22; border: 1px solid #30363d; border-radius: 12px;
    padding: 40px; width: 100%; max-width: 480px;
    box-shadow: 0 8px 24px rgba(0,0,0,.4);
  }
  .logo { font-size: 24px; font-weight: 700; color: #58a6ff; margin-bottom: 4px; }
  .subtitle { color: #8b949e; font-size: 14px; margin-bottom: 28px; }
  .step-badge {
    display: inline-block; background: #1f6feb22; color: #58a6ff;
    font-size: 12px; padding: 3px 10px; border-radius: 20px; margin-bottom: 16px;
  }
  label { display: block; font-size: 13px; color: #8b949e; margin: 18px 0 6px; font-weight: 600; }
  input[type=text], input[type=email] {
    width: 100%; padding: 11px 14px; background: #0d1117;
    border: 1px solid #30363d; border-radius: 8px; color: #e6edf3;
    font-size: 15px; transition: border-color .15s;
  }
  input:focus { outline: none; border-color: #58a6ff; }
  .choice-row { display: flex; gap: 10px; margin-top: 8px; }
  .choice-btn {
    flex: 1; padding: 12px; background: #0d1117; border: 1px solid #30363d;
    border-radius: 8px; color: #e6edf3; cursor: pointer; font-size: 14px;
    transition: all .15s; text-align: center;
  }
  .choice-btn:hover { border-color: #58a6ff; }
  .choice-btn.selected { background: #1f6feb33; border-color: #1f6feb; color: #58a6ff; }
  .btn {
    width: 100%; padding: 13px; background: #1f6feb; border: none; border-radius: 8px;
    color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; margin-top: 24px;
    transition: background .15s;
  }
  .btn:hover { background: #388bfd; }
  .btn:disabled { background: #30363d; cursor: not-allowed; }
  .btn-secondary { background: #21262d; }
  .btn-secondary:hover { background: #30363d; }
  .checkbox-group { margin-top: 8px; }
  .checkbox-item {
    display: flex; align-items: center; gap: 10px; padding: 10px 12px;
    background: #0d1117; border: 1px solid #30363d; border-radius: 8px;
    margin-bottom: 8px; cursor: pointer; transition: border-color .15s;
  }
  .checkbox-item:hover { border-color: #58a6ff; }
  .checkbox-item input { accent-color: #1f6feb; width: 16px; height: 16px; }
  .checkbox-item span { font-size: 14px; }
  .error {
    background: #f8514918; border: 1px solid #f8514966; color: #f85149;
    padding: 10px 14px; border-radius: 8px; font-size: 13px; margin-bottom: 16px;
  }
  .info-box {
    background: #1f6feb15; border: 1px solid #1f6feb44; border-radius: 8px;
    padding: 14px; font-size: 13px; color: #79b8ff; margin-top: 16px;
  }
  .twitch-btn {
    display: flex; align-items: center; justify-content: center; gap: 10px;
    background: #9146FF; color: #fff;
  }
  .twitch-btn:hover { background: #772ce8; }
  .divider { border: none; border-top: 1px solid #30363d; margin: 24px 0; }
  .success-icon { font-size: 56px; text-align: center; margin-bottom: 16px; }
  .field-note { font-size: 12px; color: #8b949e; margin-top: 4px; }
  a { color: #58a6ff; }
`;

function pageShell(title, subtitle, step, stepLabel, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} — EsportBettingBot</title>
<style>${CSS}</style>
</head>
<body>
  <div class="card">
    <div class="logo">🎮 EsportBettingBot</div>
    <div class="subtitle">${subtitle}</div>
    <div class="step-badge">Step ${step} of 3 — ${stepLabel}</div>
    ${body}
  </div>
</body>
</html>`;
}

/* ---------- Page 1: Owner info + Bot name ---------- */
function page1(error = "", prefill = {}) {
  const body = `
    ${error ? `<div class="error">${error}</div>` : ""}
    <form method="POST" action="/api/step1" id="step1Form">
      <label for="nickname">Bot Owner Nickname *</label>
      <input type="text" id="nickname" name="nickname" required maxlength="50"
             placeholder="e.g. FragMaster99" value="${prefill.nickname || ""}">

      <label for="email">Email Address *</label>
      <input type="email" id="email" name="email" required maxlength="120"
             placeholder="you@example.com" value="${prefill.email || ""}">

      <div class="divider"></div>

      <label>Bot Name — choose one *</label>
      <div class="choice-row" id="botNameChoice">
        <button type="button" class="choice-btn" data-value="custom" onclick="pickName('custom')">
          ✏️ Type Custom Name
        </button>
        <button type="button" class="choice-btn" data-value="standard" onclick="pickName('standard')">
          ✅ Keep Standard Name
        </button>
      </div>
      <input type="hidden" name="bot_name_choice" id="botNameChoiceInput" required>

      <div id="customNameWrap" style="display:none;">
        <label for="custom_bot_name">Custom EsportBettingBot Name</label>
        <input type="text" id="custom_bot_name" name="custom_bot_name" maxlength="40"
               placeholder="e.g. ApexBettingPro">
        <div class="field-note">Letters, numbers, underscores only. 3–40 chars.</div>
      </div>

      <button type="submit" class="btn">Continue → Twitch Setup</button>
    </form>

    <script>
      function pickName(val) {
        document.getElementById('botNameChoiceInput').value = val;
        document.querySelectorAll('#botNameChoice .choice-btn').forEach(b => {
          b.classList.toggle('selected', b.dataset.value === val);
        });
        document.getElementById('customNameWrap').style.display = val === 'custom' ? 'block' : 'none';
        if (val === 'custom') document.getElementById('custom_bot_name').focus();
      }
      // Re-select on error re-render
      const preChoice = "${prefill.bot_name_choice || ""}";
      if (preChoice) pickName(preChoice);
    </script>
  `;
  return pageShell("Bot Owner Setup", "Set up your betting bot in 3 quick steps", 1, "Owner & Bot Name", body);
}

/* ---------- Page 2: Twitch community + OAuth ---------- */
function page2(session, error = "") {
  const linked = session.twitch_login;
  const body = `
    ${error ? `<div class="error">${error}</div>` : ""}

    <p style="color:#8b949e;font-size:14px;line-height:1.6;">
      Link the Twitch channel where <strong style="color:#e6edf3">${escapeHtml(session.preferred_bot)}</strong> will go live.
    </p>

    <form method="POST" action="/api/step2" id="step2Form">
      <label for="twitch_channel">Twitch Community / Channel Name *</label>
      <input type="text" id="twitch_channel" name="twitch_channel" required maxlength="60"
             placeholder="e.g. apexlegends" value="${escapeHtml(session.twitch_channel || "")}">
      <div class="field-note">The bot will join this channel's chat.</div>

      <div class="divider"></div>

      ${linked ? `
        <div class="info-box">
          ✅ <strong>Twitch linked:</strong> ${escapeHtml(session.twitch_login)}
          ${session.twitch_scopes_includes_chat ? " · chat read/write granted" : ""}
        </div>
        <input type="hidden" name="twitch_linked" value="1">
      ` : `
        <p style="color:#8b949e;font-size:13px;margin-bottom:10px;">
          Authorize the bot on your Twitch account (opens Twitch login):
        </p>
        <a class="btn twitch-btn" href="/auth/twitch?sid=${session.id}"
           style="text-decoration:none;display:flex;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z"/></svg>
          Connect Twitch Account
        </a>
        <div class="field-note" style="margin-top:8px;">
          Required scopes: <code>user:read:email</code>, <code>channel:read:subscriptions</code>, <code>chat:read</code>, <code>chat:edit</code>
        </div>
      `}

      <button type="submit" class="btn">Continue → Final Setup</button>
    </form>
  `;
  return pageShell("Twitch Link", "Connect your Twitch community", 2, "Twitch Channel", body);
}

/* ---------- Page 3: Character, server, pool, wiki ---------- */
function page3(session, error = "") {
  const chars = [
    { id: "simple",       label: "🤖 Simple",       desc: "Basic commands, minimal personality" },
    { id: "coach",        label: "🎯 Coach",        desc: "Analyzes gameplay, gives betting tips" },
    { id: "betting-high", label: "🔥 Betting-High", desc: "Aggressive high-stakes style" },
  ];
  const servers = [
    { id: "EU",          label: "🇪🇺 EU" },
    { id: "NA",          label: "🇺🇸 NA" },
    { id: "APAC-NORTH",  label: "🌏 Apac North" },
    { id: "APAC-SOUTH",  label: "🌏 Apac South" },
  ];
  const pools = [
    { id: "universal",   label: "🌐 Universal Betting Pool",  desc: "Shared pool with all users" },
    { id: "selfhosted",  label: "🔒 Selfhosted Private Pools", desc: "Private pool, just your community" },
  ];

  const body = `
    ${error ? `<div class="error">${error}</div>` : ""}
    <form method="POST" action="/api/complete" id="step3Form">
      <input type="hidden" name="sid" value="${session.id}">

      <label>Bot Character *</label>
      <div class="checkbox-group">
        ${chars.map(c => `
          <label class="checkbox-item">
            <input type="radio" name="bot_character" value="${c.id}" required>
            <span><strong>${c.label}</strong> — ${c.desc}</span>
          </label>`).join("")}
      </div>

      <label>Server Host *</label>
      <div class="checkbox-group">
        ${servers.map(s => `
          <label class="checkbox-item">
            <input type="radio" name="server_host" value="${s.id}" required>
            <span>${s.label}</span>
          </label>`).join("")}
      </div>

      <label>Betting Pool *</label>
      <div class="checkbox-group">
        ${pools.map(p => `
          <label class="checkbox-item">
            <input type="radio" name="pool_mode" value="${p.id}" required>
            <span><strong>${p.label}</strong> — ${p.desc}</span>
          </label>`).join("")}
      </div>

      <div class="divider"></div>

      <label class="checkbox-item" style="border-color:#1f6feb66;background:#1f6feb11;">
        <input type="checkbox" name="wiki_approved" value="1" required>
        <span>
          ✅ <strong>Setup Done &amp; Boot EsportBettingBot Wiki Page</strong><br>
          <small style="color:#8b949e;">
            I promise to read the <a href="${WIKI_URL}" target="_blank">EsportBettingBot Wiki</a>
            before using my bot. I understand misconfiguration can break my channel's betting pool.
          </small>
        </span>
      </label>

      <button type="submit" class="btn">🚀 Complete Setup &amp; Create My Bot</button>
    </form>
  `;
  return pageShell("Final Setup", "Configure your bot's behavior", 3, "Configuration", body);
}

/* ---------- Success page ---------- */
function successPage(email, botName) {
  const body = `
    <div class="success-icon">🎉</div>
    <h2 style="text-align:center;margin-bottom:8px;">You're all set!</h2>
    <p style="text-align:center;color:#8b949e;font-size:14px;line-height:1.7;">
      <strong style="color:#e6edf3">${escapeHtml(botName)}</strong> is being provisioned.<br>
      A confirmation email with your account details and setup guide<br>
      is on its way to <strong style="color:#58a6ff">${escapeHtml(email)}</strong>.
    </p>
    <div class="info-box" style="margin-top:24px;text-align:center;">
      📖 While you wait, bookmark the <a href="${WIKI_URL}" target="_blank">Wiki</a> — you'll need it!
    </div>
  `;
  return pageShell("Setup Complete", "", 3, "Done", body);
}

/* ============================================================
   HELPERS
   ============================================================ */

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function redirect(url, status = 302) {
  return new Response(null, { status, headers: { Location: url } });
}

/** HMAC-signed session cookie so users can't tamper with their session id */
async function signSessionId(sid, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(sid));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function makeSessionCookie(sid, secret) {
  const sig = await signSessionId(sid, secret);
  return `ob_sid=${sid}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200`;
}

async function verifySessionCookie(cookieHeader, secret) {
  const m = /ob_sid=([a-f0-9-]+)\.([a-f0-9]{64})/.exec(cookieHeader || "");
  if (!m) return null;
  const expected = await signSessionId(m[1], secret);
  // constant-time compare
  if (expected.length !== m[2].length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0 ? m[1] : null;
}

/* ============================================================
   SUPABASE CLIENTS
   ============================================================ */

function pwaClient(env) {
  return createClient(env.SUPABASE_PWA_URL, env.SUPABASE_PWA_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}
function hostedClient(env) {
  return createClient(env.SUPABASE_HOSTED_URL, env.SUPABASE_HOSTED_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}

/* ============================================================
   SESSION STORE (onboarding_sessions table)
   ============================================================ */

async function getSession(env, sid) {
  const { data, error } = await pwaClient(env)
    .from("onboarding_sessions")
    .select("*")
    .eq("id", sid)
    .single();
  if (error) return null;
  return data;
}

async function createSession(env, payload) {
  const { data, error } = await pwaClient(env)
    .from("onboarding_sessions")
    .insert({ email: payload.email, payload })
    .select()
    .single();
  if (error) throw new Error("session_create: " + error.message);
  return data;
}

async function updateSession(env, sid, patch) {
  const { data: existing } = await pwaClient(env)
    .from("onboarding_sessions").select("payload").eq("id", sid).single();
  const newPayload = { ...existing.payload, ...patch };
  const { error } = await pwaClient(env)
    .from("onboarding_sessions")
    .update({ payload: newPayload, updated_at: new Date().toISOString() })
    .eq("id", sid);
  if (error) throw new Error("session_update: " + error.message);
  return newPayload;
}

/* ============================================================
   EMAIL
   ============================================================ */

function buildEmailHtml({ name, email, botName, botCharacter, serverHost, poolMode, twitchChannel }) {
  const charLabel = { simple: "🤖 Simple", coach: "🎯 Coach", "betting-high": "🔥 Betting-High" }[botCharacter] || botCharacter;
  const poolLabel = { universal: "🌐 Universal Betting Pool", selfhosted: "🔒 Selfhosted Private Pools" }[poolMode] || poolMode;
  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#0d1117;font-family:Segoe UI,system-ui,sans-serif;">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px;">
    <div style="background:#161b22;border:1px solid #30363d;border-radius:12px;padding:32px;">
      <h1 style="color:#58a6ff;font-size:22px;margin:0 0 8px;">🎮 Welcome to EsportBettingBot!</h1>
      <p style="color:#8b949e;font-size:14px;margin:0 0 24px;">Your bot is provisioned and ready to configure.</p>

      <h2 style="color:#e6edf3;font-size:15px;margin:0 0 12px;">📋 Your Account</h2>
      <table style="width:100%;border-collapse:collapse;font-size:14px;color:#c9d1d9;">
        <tr><td style="padding:6px 0;color:#8b949e;width:140px;">Owner</td><td>${escapeHtml(name)}</td></tr>
        <tr><td style="padding:6px 0;color:#8b949e;">Email</td><td>${escapeHtml(email)}</td></tr>
        <tr><td style="padding:6px 0;color:#8b949e;">Bot Name</td><td>${escapeHtml(botName)}</td></tr>
        <tr><td style="padding:6px 0;color:#8b949e;">Character</td><td>${charLabel}</td></tr>
        <tr><td style="padding:6px 0;color:#8b949e;">Server</td><td>${serverHost}</td></tr>
        <tr><td style="padding:6px 0;color:#8b949e;">Pool</td><td>${poolLabel}</td></tr>
        <tr><td style="padding:6px 0;color:#8b949e;">Channel</td><td>twitch.tv/${escapeHtml(twitchChannel)}</td></tr>
      </table>

      <h2 style="color:#e6edf3;font-size:15px;margin:24px 0 12px;">🚀 Next Steps — Twitch Bot &amp; App Setup</h2>
      <ol style="color:#c9d1d9;font-size:14px;line-height:1.8;padding-left:20px;margin:0;">
        <li>Go to <a href="https://dev.twitch.tv/console" style="color:#58a6ff;">Twitch Developer Console</a> → your app → copy <strong>Client ID</strong> into your bot dashboard.</li>
        <li>Set OAuth Redirect URL to <code style="background:#0d1117;padding:2px 6px;border-radius:4px;">https://your-bot-domain.com/auth/twitch/callback</code></li>
        <li>Generate a Client Secret and store it securely (never share it).</li>
        <li>Invite the bot to your channel: <code style="background:#0d1117;padding:2px 6px;border-radius:4px;">/mod ${escapeHtml(botName.toLowerCase())}</code></li>
        <li>Read the full guide: <a href="${WIKI_URL}" style="color:#58a6ff;">EsportBettingBot Wiki</a></li>
      </ol>

      <div style="background:#1f6feb15;border:1px solid #1f6feb44;border-radius:8px;padding:14px;margin-top:24px;font-size:13px;color:#79b8ff;">
        ⚠️ <strong>Important:</strong> Your bot enters <em>pending</em> status until you finish the Twitch app steps above. Betting pools stay locked until then.
      </div>
    </div>
    <p style="color:#484f58;font-size:12px;text-align:center;margin-top:16px;">
      EsportBettingBot · You received this because you completed onboarding.
    </p>
  </div>
</body></html>`;
}

async function sendConfirmationEmail(env, user) {
  const html = buildEmailHtml(user);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: user.email,
      subject: `🎮 ${user.botName} is ready — setup guide inside`,
      html,
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error("resend: " + txt);
  }
  return res.json();
}

/* ============================================================
   VALIDATORS
   ============================================================ */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOTNAME_RE = /^[A-Za-z0-9_]{3,40}$/;

function validateStep1(fields) {
  const { nickname, email, bot_name_choice, custom_bot_name } = fields;
  if (!nickname || nickname.trim().length < 2) return "Nickname must be at least 2 characters.";
  if (!email || !EMAIL_RE.test(email)) return "Please enter a valid email address.";
  if (bot_name_choice !== "custom" && bot_name_choice !== "standard")
    return "Please choose a bot name option.";
  if (bot_name_choice === "custom" && !BOTNAME_RE.test(custom_bot_name || ""))
    return "Custom bot name: 3–40 chars, letters/numbers/underscores only.";
  return null;
}

/* ============================================================
   MAIN HANDLER
   ============================================================ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      /* ---------- PAGE 1 ---------- */
      if (path === "/" && method === "GET") {
        return html(page1());
      }

      if (path === "/api/step1" && method === "POST") {
        const form = await request.formData();
        const fields = Object.fromEntries(form.entries());
        const err = validateStep1(fields);
        if (err) return html(page1(err, fields), 400);

        const preferredBot = fields.bot_name_choice === "custom"
          ? fields.custom_bot_name.trim()
          : "EsportBettingBot Standard";

        const session = await createSession(env, {
          nickname: fields.nickname.trim(),
          email: fields.email.trim().toLowerCase(),
          bot_name_choice: fields.bot_name_choice,
          custom_bot_name: fields.custom_bot_name?.trim() || null,
          preferred_bot: preferredBot,
        });

        return redirect("/page2", 302, {
          "Set-Cookie": await makeSessionCookie(session.id, env.HMAC_SECRET),
        });
      }

      /* ---------- PAGE 2 ---------- */
      if (path === "/page2" && method === "GET") {
        const sid = await verifySessionCookie(request.headers.get("Cookie"), env.HMAC_SECRET);
        if (!sid) return redirect("/");
        const session = await getSession(env, sid);
        if (!session) return redirect("/");
        return html(page2({ ...session.payload, id: session.id }));
      }

      /* Twitch OAuth start */
      if (path === "/auth/twitch" && method === "GET") {
        const sid = url.searchParams.get("sid");
        if (!sid) return redirect("/");
        const state = await signSessionId(sid, env.HMAC_SECRET);
        const scopes = [
          "user:read:email",
          "channel:read:subscriptions",
          "chat:read",
          "chat:edit",
        ].join(" ");
        const oauthUrl =
          `https://id.twitch.tv/oauth2/authorize` +
          `?client_id=${encodeURIComponent(env.TWITCH_CLIENT_ID)}` +
          `&redirect_uri=${encodeURIComponent(env.TWITCH_REDIRECT_URI)}` +
          `&response_type=code` +
          `&scope=${encodeURIComponent(scopes)}` +
          `&state=${encodeURIComponent(sid + "." + state)}`;
        return redirect(oauthUrl);
      }

      /* Twitch OAuth callback */
      if (path === "/auth/twitch/callback" && method === "GET") {
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state") || "";
        const [sid, sig] = state.split(".");
        if (!code || !sid || !sig) return html(page1("Twitch auth failed — please try again."));
        const expected = await signSessionId(sid, env.HMAC_SECRET);
        if (sig !== expected) return html(page1("Invalid auth state — please start over."));

        // Exchange code for tokens
        const tokenRes = await fetch("https://id.twitch.tv/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: env.TWITCH_CLIENT_ID,
            client_secret: env.TWITCH_CLIENT_SECRET,
            code,
            grant_type: "authorization_code",
            redirect_uri: env.TWITCH_REDIRECT_URI,
          }),
        });
        if (!tokenRes.ok) return html(page1("Twitch token exchange failed."));
        const tokens = await tokenRes.json();

        // Get Twitch user info
        const userRes = await fetch("https://api.twitch.tv/helix/users", {
          headers: {
            Authorization: `Bearer ${tokens.access_token}`,
            "Client-Id": env.TWITCH_CLIENT_ID,
          },
        });
        if (!userRes.ok) return html(page1("Could not fetch Twitch profile."));
        const userData = (await userRes.json()).data?.[0];
        if (!userData) return html(page1("Twitch profile not found."));

        await updateSession(env, sid, {
          twitch_user_id: userData.id,
          twitch_login: userData.login,
          twitch_access_token: tokens.access_token,
          twitch_refresh_token: tokens.refresh_token,
          twitch_scopes_includes_chat: (tokens.scope || []).includes("chat:edit"),
        });

        return redirect("/page2", 302, {
          "Set-Cookie": await makeSessionCookie(sid, env.HMAC_SECRET),
        });
      }

      /* Step 2 submit → Page 3 */
      if (path === "/api/step2" && method === "POST") {
        const sid = await verifySessionCookie(request.headers.get("Cookie"), env.HMAC_SECRET);
        if (!sid) return redirect("/");
        const form = await request.formData();
        const twitchChannel = (form.get("twitch_channel") || "").trim().toLowerCase();
        const twitchLinked = form.get("twitch_linked") === "1";

        if (!twitchChannel || !/^[a-z0-9_]{3,25}$/.test(twitchChannel)) {
          const session = await getSession(env, sid);
          return html(page2({ ...session.payload, id: sid },
            "Twitch channel name: 3–25 chars, lowercase letters/numbers/underscores."), 400);
        }
        if (!twitchLinked) {
          const session = await getSession(env, sid);
          return html(page2({ ...session.payload, id: sid },
            "Please connect your Twitch account before continuing."), 400);
        }

        await updateSession(env, sid, { twitch_channel: twitchChannel });
        return redirect("/page3");
      }

      /* ---------- PAGE 3 ---------- */
      if (path === "/page3" && method === "GET") {
        const sid = await verifySessionCookie(request.headers.get("Cookie"), env.HMAC_SECRET);
        if (!sid) return redirect("/");
        const session = await getSession(env, sid);
        if (!session) return redirect("/");
        if (!session.payload.twitch_user_id) return redirect("/page2");
        return html(page3({ ...session.payload, id: sid }));
      }

      /* ---------- COMPLETE ---------- */
      if (path === "/api/complete" && method === "POST") {
        const form = await request.formData();
        const sid = (form.get("sid") || "").trim();
        const cookieSid = await verifySessionCookie(request.headers.get("Cookie"), env.HMAC_SECRET);
        if (!sid || sid !== cookieSid) return redirect("/");

        const session = await getSession(env, sid);
        if (!session) return redirect("/");
        const p = session.payload;

        const botCharacter = form.get("bot_character");
        const serverHost = form.get("server_host");
        const poolMode = form.get("pool_mode");
        const wikiApproved = form.get("wiki_approved") === "1";

        const charOk = ["simple", "coach", "betting-high"].includes(botCharacter);
        const hostOk = ["EU", "NA", "APAC-NORTH", "APAC-SOUTH"].includes(serverHost);
        const poolOk = ["universal", "selfhosted"].includes(poolMode);

        if (!charOk || !hostOk || !poolOk || !wikiApproved) {
          return html(page3({ ...p, id: sid },
            "Please complete all required fields, including the Wiki approval checkbox."), 400);
        }

        /* ---- 1. PWA DB: hosted_users ---- */
        const pwa = pwaClient(env);
        const { data: existingUser } = await pwa
          .from("hosted_users").select("id").eq("email", p.email).single();

        let userId;
        if (existingUser) {
          userId = existingUser.id;
          await pwa.from("hosted_users").update({
            name: p.nickname,
            preferred_bot: p.preferred_bot,
            bot_name_custom: p.custom_bot_name,
            twitch_channel: p.twitch_channel,
            twitch_user_id: p.twitch_user_id,
            twitch_login: p.twitch_login,
            twitch_access_token: p.twitch_access_token,
            twitch_refresh_token: p.twitch_refresh_token,
            bot_character: botCharacter,
            server_host: serverHost,
            pool_mode: poolMode,
            wiki_approved: true,
            setup_completed_at: new Date().toISOString(),
          }).eq("id", userId);
        } else {
          const { data: newUser, error: userErr } = await pwa
            .from("hosted_users")
            .insert({
              email: p.email,
              name: p.nickname,
              preferred_bot: p.preferred_bot,
              bot_name_custom: p.custom_bot_name,
              twitch_channel: p.twitch_channel,
              twitch_user_id: p.twitch_user_id,
              twitch_login: p.twitch_login,
              twitch_access_token: p.twitch_access_token,
              twitch_refresh_token: p.twitch_refresh_token,
              bot_character: botCharacter,
              server_host: serverHost,
              pool_mode: poolMode,
              wiki_approved: true,
              setup_completed_at: new Date().toISOString(),
            })
            .select().single();
          if (userErr) throw new Error("hosted_users insert: " + userErr.message);
          userId = newUser.id;
        }

        /* ---- 2. PWA DB: wallet + starter currency ---- */
        const { data: wallet } = await pwa
          .from("wallets")
          .upsert(
            { user_id: userId, currency_code: "EBC", balance: 1000 },
            { onConflict: "user_id,currency_code" }
          )
          .select().single();

        await pwa.from("wallet_ledger").insert({
          wallet_id: wallet.id,
          amount: 1000,
          reason: "onboarding_welcome_bonus",
        });

        /* ---- 3. Hosted Bots DB: bot config copy ---- */
        const hosted = hostedClient(env);
        const { error: botErr } = await hosted
          .from("hosted_bot_configs")
          .upsert({
            user_email: p.email,
            user_id: userId,
            bot_name: p.preferred_bot,
            bot_character: botCharacter,
            server_host: serverHost,
            pool_mode: poolMode,
            twitch_channel: p.twitch_channel,
            twitch_user_id: p.twitch_user_id,
            twitch_access_token: p.twitch_access_token,
            twitch_refresh_token: p.twitch_refresh_token,
            status: "pending",
            config: {
              source: "onboarding_worker",
              wiki_approved: true,
              onboarded_at: new Date().toISOString(),
            },
          }, { onConflict: "user_email" });

        if (botErr) {
          // Non-fatal: log, but still email user. Retry via cron later.
          console.error("hosted_bot_configs upsert failed:", botErr.message);
        }

        /* ---- 4. Clean up session ---- */
        await pwa.from("onboarding_sessions").delete().eq("id", sid);

        /* ---- 5. Send confirmation email ---- */
        try {
          await sendConfirmationEmail(env, {
            name: p.nickname,
            email: p.email,
            botName: p.preferred_bot,
            botCharacter,
            serverHost,
            poolMode,
            twitchChannel: p.twitch_channel,
          });
        } catch (e) {
          console.error("email failed:", e.message);
          // Still show success — email can be resent from admin
        }

        return html(successPage(p.email, p.preferred_bot), 200, {
          "Set-Cookie": "ob_sid=; Path=/; HttpOnly; Max-Age=0",
        });
      }

      if (path === "/success" && method === "GET") {
        return html(successPage("your email", "your bot"));
      }

      /* Health check */
      if (path === "/health") return json({ ok: true, ts: Date.now() });

      return html(page1("Page not found — start from the beginning."), 404);
    } catch (e) {
      console.error(e);
      return html(page1("Something went wrong: " + escapeHtml(e.message)), 500);
    }
  },
};

/* ---------- tiny html helper with headers ---------- */
function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...extraHeaders },
  });
}

