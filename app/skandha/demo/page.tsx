'use client';
/// <reference types="../../../global" />

/**
 * Skandha demo: one-to-many watch party.
 * Live/sample video + editorially published widgets (program timeline) + live chat.
 *
 * Built to be embedded in an iframe:
 *
 *   <iframe src="https://<host>/skandha/demo" width="100%" height="720"
 *           allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
 *
 * Chat transport: the SDK uses PubNub only if the LiveLike app has a PubNub subscribe key.
 * Without one it short-polls the chat-events API automatically (interval = app's
 * api_polling_interval).
 *
 * Widgets: <livelike-widgets> only receives newly published widgets over PubNub (no polling
 * fallback in the SDK), so without PubNub it would load once and never update. WidgetFeed
 * below polls the program's published-widgets API instead and renders each widget with the
 * @livelike/widget-elements components (<text-poll widgetid="...">, etc.).
 */

import { createElement, useEffect, useRef, useState } from 'react';

// Skandha Dev app / "Demo - Classroom" program and its default chat room.
const CONFIG = {
  clientId: 'q69h8twlp2JYpvv9j58Bx2VA7AYo5HDTzXQIStaH',
  programId: '95f11996-ae3d-49a6-a732-9da2b36807f2',
  roomId: '2e9e7818-e5a3-40fb-89fd-567ba83d5527',
  // Fallback only: the player uses the program's stream_url when it is set.
  video: 'https://samplelib.com/mp4/sample-5s.mp4',
  title: 'Live Watch Party',
  // Leaderboard tab uses the first leaderboard linked to the program; set this to force one.
  leaderboardId: '',
};

const LEADERBOARD_POLL_MS = 15000;
const LEADERBOARD_TOP_N = 10;

// How often to check for newly published widgets.
const WIDGET_POLL_MS = 5000;
const API_BASE = 'https://cf-blast.livelikecdn.com/api/v1';

// Widget kinds @livelike/widget-elements provides, rendered as <{kind} widgetid="...">.
// Prediction follow-ups have no element of their own: the original prediction element
// shows the Correct!/Incorrect! result once its follow-up is published.
const RENDERABLE_KINDS = new Set([
  'text-poll', 'image-poll', 'text-quiz', 'image-quiz', 'text-prediction', 'image-prediction',
  'emoji-slider', 'text-ask', 'cheer-meter',
]);

type PublishedWidget = { id: string; kind: string };

type Program = {
  stream_url?: string | null;
  timeline_url: string;
  leaderboards?: { id: string; name?: string }[];
};

type LeaderboardEntry = {
  profile_id: string;
  profile_nickname: string;
  rank: number;
  score: number;
};

// One program lookup shared by the video player (stream_url) and the widget feed (timeline_url).
let programPromise: Promise<Program> | null = null;
function getProgram(): Promise<Program> {
  programPromise ??= fetch(`${API_BASE}/programs/${CONFIG.programId}/`).then((r) => {
    if (!r.ok) throw new Error(`Program lookup failed: ${r.status}`);
    return r.json();
  });
  programPromise.catch(() => (programPromise = null)); // allow a retry after a failure
  return programPromise;
}

const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';

type Tab = 'chat' | 'widgets' | 'leaderboard';

const TAB_LABELS: Record<Tab, string> = {
  chat: 'Live Chat',
  widgets: 'Polls & Quizzes',
  leaderboard: 'Leaderboard',
};

function youTubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|live\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

// Profanity filter: chat messages (chatroom-messages API and live events) may carry a
// filtered_message alongside message. The SDK renders `isFiltered ? filtered_message : message`,
// but only sets isFiltered for other users' messages tagged content_filter "profanity".
// Patch the message-item elements so filtered_message is shown whenever it is present.
function showFilteredMessageText() {
  for (const tag of ['livelike-message-item', 'livelike-livechat-message-item']) {
    const proto = customElements.get(tag)?.prototype as
      | { update: (changed: unknown) => void; __skFiltered?: boolean }
      | undefined;
    if (!proto || proto.__skFiltered) continue;
    const update = proto.update;
    proto.update = function (this: { message?: { filtered_message?: string | null; isFiltered?: boolean } }, changed) {
      const m = this.message;
      if (m?.filtered_message) m.isFiltered = true;
      return update.call(this, changed);
    };
    proto.__skFiltered = true;
  }
}

// ---- Flairs -------------------------------------------------------------------------------
// Flairs are assigned per profile (LiveLike Flairs API). One public request can look up many
// senders by repeating profile_id. An assignment with no scope applies app-wide; a scoped one
// is used only when it targets this chat room.

type Flair = { id: string; name: string; image?: string | null; text_color: string; background_color: string };
type FlairAssignment = {
  is_active: boolean;
  flair: Flair & { is_active: boolean };
  profile: { id: string };
  scope: { resource_id?: string | null; resource_uuid?: string | null } | null;
};

const FLAIR_BATCH = 40;
const flairCache = new Map<string, Flair[]>(); // profile id -> flairs ([] = none)
const flairInflight = new Map<string, Promise<void>>();

function flairInScope(scope: FlairAssignment['scope']): boolean {
  const target = scope?.resource_uuid ?? scope?.resource_id;
  return !target || target === CONFIG.roomId;
}

async function fetchFlairBatch(ids: string[]): Promise<void> {
  const qs = new URLSearchParams({ client_id: CONFIG.clientId, page_size: '100' });
  ids.forEach((id) => qs.append('profile_id', id));
  const found = new Map<string, Flair[]>(ids.map((id) => [id, []]));
  try {
    let url: string | null = `${API_BASE}/flair-assignments/?${qs}`;
    while (url) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Flair lookup failed: ${r.status}`);
      const page: { results: FlairAssignment[]; next: string | null } = await r.json();
      for (const a of page.results) {
        if (a.is_active && a.flair?.is_active && flairInScope(a.scope)) found.get(a.profile.id)?.push(a.flair);
      }
      url = page.next;
    }
  } catch (e) {
    console.error(e); // cache as "no flair" so a failing lookup isn't retried on every render
  }
  found.forEach((flairs, id) => flairCache.set(id, flairs));
}

/** Loads flairs for any of these profiles not already cached. */
function loadFlairs(profileIds: (string | undefined)[]): Promise<void> {
  const ids = [...new Set(profileIds.filter((id): id is string => !!id))];
  const waits: Promise<void>[] = [];
  const missing: string[] = [];
  for (const id of ids) {
    if (flairCache.has(id)) continue;
    const pending = flairInflight.get(id);
    if (pending) waits.push(pending);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += FLAIR_BATCH) {
    const batch = missing.slice(i, i + FLAIR_BATCH);
    const req = fetchFlairBatch(batch).finally(() => batch.forEach((id) => flairInflight.delete(id)));
    batch.forEach((id) => flairInflight.set(id, req));
    waits.push(req);
  }
  return Promise.all(waits).then(() => undefined);
}

function FlairTags({ profileId }: { profileId?: string }) {
  const flairs = (profileId && flairCache.get(profileId)) || [];
  return (
    <>
      {flairs.map((f) => (
        <span key={f.id} className="sk-flair" style={{ color: f.text_color, background: f.background_color }} title={f.name}>
          {f.image && <img src={f.image} alt="" />}
          {f.name}
        </span>
      ))}
    </>
  );
}

// Chat: the SDK renders message items itself, so add the sender's flair after each render.
let flairQueue = new Set<string>();
let flairQueueTimer: ReturnType<typeof setTimeout> | undefined;

function renderChatFlair(item: Element & { message?: { sender_id?: string; isDeleted?: boolean } }) {
  const senderId = item.message?.sender_id;
  const nameEl = item.querySelector('.sender-name');
  if (!senderId || !nameEl || nameEl.closest('livelike-message-item') !== item) return;
  const flairs = flairCache.get(senderId);
  if (flairs === undefined) {
    // Batch senders that appear together (initial history load, bursts of messages).
    flairQueue.add(senderId);
    flairQueueTimer ??= setTimeout(() => {
      const ids = [...flairQueue];
      flairQueue = new Set();
      flairQueueTimer = undefined;
      loadFlairs(ids).then(() => document.querySelectorAll('livelike-message-item').forEach((el) => renderChatFlair(el)));
    }, 150);
    return;
  }
  nameEl.querySelector('.sk-flairs')?.remove();
  if (!flairs.length || item.message?.isDeleted) return;
  const holder = document.createElement('span');
  holder.className = 'sk-flairs';
  for (const f of flairs) {
    const tag = document.createElement('span');
    tag.className = 'sk-flair';
    tag.title = f.name;
    tag.style.color = f.text_color;
    tag.style.background = f.background_color;
    if (f.image) {
      const img = document.createElement('img');
      img.src = f.image;
      img.alt = '';
      tag.append(img);
    }
    tag.append(f.name);
    holder.append(tag);
  }
  nameEl.append(holder);
}

function showChatFlairs() {
  const proto = customElements.get('livelike-message-item')?.prototype as
    | { updated?: (changed: unknown) => void; __skFlair?: boolean }
    | undefined;
  if (!proto || proto.__skFlair) return;
  const updated = proto.updated;
  proto.updated = function (this: Element, changed) {
    updated?.call(this, changed);
    renderChatFlair(this);
  };
  proto.__skFlair = true;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

function VideoPlayer({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const ytId = youTubeId(src);

  useEffect(() => {
    const video = ref.current;
    if (!video || ytId) return;

    let hls: any;
    const isHls = /\.m3u8(\?|$)/i.test(src);

    if (!isHls || video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src; // mp4, or HLS on Safari / iOS
      return;
    }

    loadScript(HLS_CDN)
      .then(() => {
        const Hls = (window as any).Hls;
        if (!Hls?.isSupported()) return;
        hls = new Hls({ lowLatencyMode: true });
        hls.loadSource(src);
        hls.attachMedia(video);
      })
      .catch((e) => console.error(e));

    return () => hls?.destroy();
  }, [src, ytId]);

  if (ytId) {
    return (
      <iframe
        style={styles.media}
        src={`https://www.youtube.com/embed/${ytId}?autoplay=1&mute=1&playsinline=1`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />
    );
  }

  return <video ref={ref} style={styles.media} controls autoPlay muted playsInline />;
}

/**
 * Polls the program's published widgets (newest first) and renders each one.
 * Existing widgets keep their React key, so they stay mounted and keep the viewer's answers.
 */
function WidgetFeed({ onNew }: { onNew: (count: number) => void }) {
  const [widgets, setWidgets] = useState<PublishedWidget[] | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const onNewRef = useRef(onNew);
  onNewRef.current = onNew;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async (timelineUrl: string) => {
      try {
        // The CDN caches this list for 30s; the cache-buster keeps updates within one poll.
        const sep = timelineUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${timelineUrl}${sep}_=${Date.now()}`);
        const data = await res.json();
        const list: PublishedWidget[] = (data.results || [])
          .filter((w: any) => RENDERABLE_KINDS.has(w.kind))
          .map((w: any) => ({ id: w.id, kind: w.kind }));

        if (cancelled) return;
        if (seen.current) {
          const fresh = list.filter((w) => !seen.current!.has(w.id)).length;
          if (fresh) onNewRef.current(fresh);
        }
        seen.current = new Set(list.map((w) => w.id));
        setWidgets(list);
      } catch (e) {
        console.error('Widget poll failed', e);
      }
      if (!cancelled) timer = setTimeout(() => poll(timelineUrl), WIDGET_POLL_MS);
    };

    getProgram()
      .then((program) => {
        if (!cancelled) poll(program.timeline_url);
      })
      .catch((e) => console.error('Program lookup failed', e));

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (!widgets) return <Notice>Loading…</Notice>;
  if (!widgets.length) return <Notice>No polls or quizzes yet. They'll appear here when published.</Notice>;

  return (
    <div className="sk-widgets">
      {widgets.map((w) => (
        <div key={w.id} className="sk-widget">
          {createElement(w.kind, { widgetid: w.id })}
        </div>
      ))}
    </div>
  );
}

export default function SkandhaDemoPage() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const [unseen, setUnseen] = useState(0);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  useEffect(() => {
    let cancelled = false;
    getProgram()
      .then((p) => !cancelled && setVideoSrc(p.stream_url || CONFIG.video))
      .catch((e) => {
        console.error(e);
        if (!cancelled) setVideoSrc(CONFIG.video);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        // widget-elements wraps the engagement SDK's init (once only) and registers
        // <text-poll>, <image-quiz>, etc. Chat uses the same SDK instance.
        const WidgetElements = await import('@livelike/widget-elements');
        await WidgetElements.LiveLikeInit({ clientId: CONFIG.clientId });
        const { default: LiveLike } = await import('@livelike/engagementsdk');
        showFilteredMessageText();
        showChatFlairs();
        // Room visibility is "members": join so this viewer can post. "Already exists" is fine.
        // A brand-new profile can get a transient 403 "application profile mismatch", so retry once.
        const join = () => LiveLike.joinChatRoom({ roomId: CONFIG.roomId });
        await join().catch(() => new Promise((r) => setTimeout(r, 1500)).then(join)).catch(() => {});
        if (!cancelled) setReady(true);
      } catch (e) {
        console.error('LiveLike init failed', e);
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const panelBody = (which: Tab) => {
    if (error) return <Notice>Failed to load LiveLike: {error}</Notice>;
    if (!ready) return <Notice>Connecting…</Notice>;
    if (which === 'leaderboard') return <LeaderboardPanel active={tab === 'leaderboard'} />;
    return which === 'chat'
      ? // showfilteredmessages: keep profanity-flagged messages instead of dropping them,
        // so they render with their filtered_message text (see showFilteredMessageText).
        // messagemenus: "⋯" button on each message (Quote / Report / Block, or Delete on your own).
        // messagequotes: adds "Quote message" to that menu. timestamps: time under each message.
        createElement('livelike-chat', {
          roomid: CONFIG.roomId,
          class: 'sk-chat',
          // Must be `true`, not '': React 19 assigns these as element properties, and '' is falsy.
          showfilteredmessages: true,
          messagemenus: true,
          messagequotes: true,
          timestamps: true,
        })
      : <WidgetFeed onNew={(n) => tabRef.current !== 'widgets' && setUnseen((u) => u + n)} />;
  };

  return (
    <div className="sk-root">
      <section className="sk-stage">
        <div style={styles.videoWrap}>
          {videoSrc && <VideoPlayer src={videoSrc} />}
          <span style={styles.livePill}>● LIVE</span>
        </div>
        <h1 style={styles.title}>{CONFIG.title}</h1>
      </section>

      <aside className="sk-panel">
        <nav style={styles.tabs}>
          {(['chat', 'widgets', 'leaderboard'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                if (t === 'widgets') setUnseen(0);
              }}
              style={{ ...styles.tab, ...(tab === t ? styles.tabActive : null) }}
            >
              {TAB_LABELS[t]}
              {t === 'widgets' && unseen > 0 && <span style={styles.badge}>{unseen}</span>}
            </button>
          ))}
        </nav>
        {/* Keep both mounted so chat history and widget state survive tab switches. */}
        <div className="sk-pane" hidden={tab !== 'chat'}>{panelBody('chat')}</div>
        <div className="sk-pane" hidden={tab !== 'widgets'}>{panelBody('widgets')}</div>
        <div className="sk-pane" hidden={tab !== 'leaderboard'}>{panelBody('leaderboard')}</div>
      </aside>

      <style>{`
        html, body { margin: 0; background: #0b0d12; }
        .sk-root {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 380px;
          gap: 16px;
          height: 100vh;
          padding: 16px;
          box-sizing: border-box;
          background: #0b0d12;
          color: #f3f4f6;
          font-family: Inter, system-ui, Arial, sans-serif;
        }
        .sk-stage { min-width: 0; display: flex; flex-direction: column; }
        .sk-panel {
          display: flex; flex-direction: column; min-height: 0;
          background: #151922; border: 1px solid #262c38; border-radius: 14px; overflow: hidden;
        }
        .sk-pane { flex: 1; min-height: 0; overflow: auto; }
        .sk-pane[hidden] { display: none; }
        .sk-chat, .sk-widgets { display: block; height: 100%; }
        /* SDK hides the per-message "⋯" menu button until hover; keep it visible (touch has no hover). */
        .sk-chat .more-icon, .sk-chat .more-icon:focus { opacity: 1 !important; }
        /* Composer textarea inherits the page's light text color; make typed text readable. */
        .sk-chat .livelike-chat-input, .sk-chat .livelike-livechat-input { color: #000; }
        .sk-widgets { padding: 12px; display: flex; flex-direction: column; gap: 12px; }
        .sk-widget > * { display: block; width: 100%; }

        .sk-lb { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
        .sk-lb-title { margin: 0; font-size: 16px; }
        .sk-lb-sub { margin: 6px 0 0; font-size: 13px; color: #9ca3af; text-transform: uppercase; letter-spacing: .5px; }
        .sk-lb-me, .sk-lb-list li {
          display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; align-items: center; gap: 8px;
          padding: 10px 12px; border-radius: 10px; background: #1c2130;
        }
        .sk-lb-me { background: #312e81; border: 1px solid #6366f1; }
        .sk-lb-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
        .sk-lb-list li.is-me { outline: 1px solid #6366f1; }
        .sk-lb-rank { font-weight: 800; color: #c7d2fe; }
        .sk-lb-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sk-lb-name small { color: #a5b4fc; }
        .sk-flair {
          display: inline-flex; align-items: center; gap: 4px; vertical-align: middle;
          margin-left: 6px; padding: 1px 7px 1px 4px; border-radius: 999px;
          font-size: 11px; font-weight: 700; line-height: 16px; white-space: nowrap;
        }
        .sk-flair img { width: 14px; height: 14px; object-fit: contain; }
        .sk-lb-score { font-weight: 700; font-variant-numeric: tabular-nums; }

        /* Narrow iframes / mobile: video on top, panel below. */
        @media (max-width: 860px) {
          .sk-root { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); padding: 0; gap: 0; }
          .sk-stage h1 { display: none; }
          .sk-panel { border-radius: 0; border: 0; }
        }
      `}</style>
    </div>
  );
}

function LeaderboardPanel({ active }: { active: boolean }) {
  const [name, setName] = useState<string>('');
  const [me, setMe] = useState<LeaderboardEntry | null>(null);
  const [myNickname, setMyNickname] = useState<string>('');
  const [top, setTop] = useState<LeaderboardEntry[] | null>(null);
  const [myId, setMyId] = useState<string | undefined>();
  const [status, setStatus] = useState<'loading' | 'none' | 'error' | 'ok'>('loading');

  useEffect(() => {
    if (!active) return; // only fetch while the tab is visible
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      try {
        const { default: LiveLike } = await import('@livelike/engagementsdk');
        const program = await getProgram();
        const leaderboardId = CONFIG.leaderboardId || program.leaderboards?.[0]?.id;
        if (!leaderboardId) {
          if (!cancelled) setStatus('none');
          return;
        }

        const profile = (LiveLike as any).userProfile ?? {};
        setMyId(profile.id);
        const leaderboard = await LiveLike.getLeaderboard({ leaderboardId });
        const [entries, mine] = await Promise.all([
          fetch(`${leaderboard.entries_url}?page_size=${LEADERBOARD_TOP_N}`).then((r) => {
            if (!r.ok) throw new Error(`Leaderboard entries failed: ${r.status}`);
            return r.json();
          }),
          // 404 when the user has no points yet: show them as unranked.
          profile.id
            ? LiveLike.getLeaderboardProfileRank({ leaderboardId, profileId: profile.id }).catch(() => null)
            : null,
        ]);
        const results: LeaderboardEntry[] = (entries.results ?? []).slice(0, LEADERBOARD_TOP_N);
        await loadFlairs([profile.id, ...results.map((e) => e.profile_id)]);
        if (cancelled) return;
        setName(leaderboard.name ?? '');
        setMyNickname(profile.nickname ?? 'You');
        setMe(mine as LeaderboardEntry | null);
        setTop(results);
        setStatus('ok');
      } catch (e) {
        console.error('Leaderboard load failed', e);
        if (!cancelled) setStatus((s) => (s === 'ok' ? s : 'error')); // keep last good data
      }
      if (!cancelled) timer = setTimeout(load, LEADERBOARD_POLL_MS);
    };
    load();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active]);

  if (status === 'loading') return <Notice>Loading…</Notice>;
  if (status === 'none') return <Notice>No leaderboard is linked to this program yet.</Notice>;
  if (status === 'error') return <Notice>Couldn't load the leaderboard.</Notice>;

  return (
    <div className="sk-lb">
      {name && <h2 className="sk-lb-title">{name}</h2>}

      <div className="sk-lb-me">
        <span className="sk-lb-rank">{me ? `#${me.rank}` : '–'}</span>
        <span className="sk-lb-name">
          {myNickname} <small>(you)</small> <FlairTags profileId={myId} />
        </span>
        <span className="sk-lb-score">{me ? me.score : 0} pts</span>
      </div>

      <h3 className="sk-lb-sub">Top {LEADERBOARD_TOP_N}</h3>
      {top && top.length ? (
        <ol className="sk-lb-list">
          {top.map((e) => (
            <li key={e.profile_id} className={e.profile_id === me?.profile_id ? 'is-me' : undefined}>
              <span className="sk-lb-rank">#{e.rank}</span>
              <span className="sk-lb-name">
                {e.profile_nickname} <FlairTags profileId={e.profile_id} />
              </span>
              <span className="sk-lb-score">{e.score} pts</span>
            </li>
          ))}
        </ol>
      ) : (
        <Notice>No scores yet. Answer polls and quizzes to get on the board.</Notice>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p style={styles.notice}>{children}</p>;
}

const styles: Record<string, React.CSSProperties> = {
  videoWrap: {
    position: 'relative',
    width: '100%',
    aspectRatio: '16 / 9',
    maxHeight: 'calc(100vh - 90px)',
    background: '#000',
    borderRadius: 14,
    overflow: 'hidden',
  },
  media: { width: '100%', height: '100%', border: 0, display: 'block', background: '#000' },
  livePill: {
    position: 'absolute',
    top: 12,
    left: 12,
    padding: '4px 10px',
    borderRadius: 999,
    background: '#e11d48',
    color: '#fff',
    fontSize: 12,
    fontWeight: 800,
    letterSpacing: 1,
    pointerEvents: 'none',
  },
  title: { margin: '14px 2px 0', fontSize: 20, fontWeight: 700 },
  tabs: { display: 'flex', borderBottom: '1px solid #262c38' },
  tab: {
    flex: 1,
    padding: '12px 8px',
    background: 'transparent',
    border: 0,
    borderBottomWidth: 2, borderBottomStyle: 'solid', borderBottomColor: 'transparent',
    color: '#9ca3af',
    fontWeight: 700,
    fontSize: 14,
    cursor: 'pointer',
  },
  badge: {
    marginLeft: 6,
    padding: '1px 7px',
    borderRadius: 999,
    background: '#e11d48',
    color: '#fff',
    fontSize: 11,
  },
  tabActive: { color: '#fff', borderBottomColor: '#6366f1' },
  notice: { margin: 0, padding: 16, color: '#9ca3af', fontSize: 14 },
};
