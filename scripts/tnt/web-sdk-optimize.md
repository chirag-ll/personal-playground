### Issue: Race Condition in Space Initialization

**The problem:**

The current code uses `Set<string>` to track which reaction spaces are initialized:

```javascript
const initializedSpacesRef = useRef<Set<string>>(new Set());
```

This creates a race condition: if two requests hit the same uninitialized space *before the first one completes*, both will pass the `if (!initializedSpacesRef.current.has(reactionSpaceId))` check and initialize the space twice.

**Why it matters:**

- Duplicate SDK calls: `getReactionSpaceDetail` and `loadReactionPackFromReactionSpace` run twice for the same space
- Wasted resources: network overhead, redundant processing
- Potential state inconsistency if the SDK doesn't handle concurrent initialization gracefully

**The fix:**

Store the initialization *promise* instead of just a boolean flag:

```javascript
const initializedSpacesRef = useRef<Map<string, Promise<void>>>(new Map());
```

Then update `loadReactionsForSpace`:

```javascript
if (!initializedSpacesRef.current.has(reactionSpaceId)) {
  const initPromise = (async () => {
    const reactionSpace = await sdk.getReactionSpaceDetail({
      reactionSpaceId,
    });
    onTargetGroupIdLoaded(reactionSpaceId, reactionSpace.target_group_id);
    await sdk.reactionPackController.loadReactionPackFromReactionSpace(
      reactionSpace
    );
  })();

  initializedSpacesRef.current.set(reactionSpaceId, initPromise);
}

// Wait for initialization to complete (whether this request started it or another one did)
await initializedSpacesRef.current.get(reactionSpaceId);
```

**Result:** Concurrent requests for the same space wait for the *same* initialization promise, eliminating duplicate calls.