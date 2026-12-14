'use client';
/// <reference types="../../global" />

import { createElement, useEffect, useState } from "react";

const CLIENT_ID = 'hvqvfNfbfSQqGUk1iFp122qku3sf83iJPQJAHcHc';

// The element tag must match the widget kind: livelike-<kind>
// e.g. text-poll, image-poll, text-quiz, image-prediction, emoji-slider, cheer-meter...
const WIDGET = {
  id: 'ff99e38e-e517-4eb4-a17e-006d58cb0f7b',
  kind: 'text-poll',
};

export default function ProLeaguePage() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        // Engagement SDK exposes `init` on its default export (and sets window.LiveLike).
        const { default: LiveLike } = await import("@livelike/engagementsdk");
        await LiveLike.init({ clientId: CLIENT_ID });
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

  if (error) return <p>Failed to load LiveLike: {error}</p>;
  if (!ready) return <p>Loading...</p>;

  return (
    <div>
      {createElement(`livelike-${WIDGET.kind}`, { widgetid: WIDGET.id })}
    </div>
  );
}
