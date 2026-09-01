-- ============================================================
-- API Call Breakdown — profile_requests
--
-- Paths arrive in several mutated forms that combine with each other:
--   1. double-encoded         %2Fapi%2Fv1%2Fprofiles%2F
--   2. doubled slashes        //api/v1//profiles/  or  %2F%2Fapi%2F%2Fv1
--   3. producer prefix        /api/v1/producer/blocked-profile-ids/
--   4. query strings          ...%3Fclient_id=...  or  ...?client_id=...
--
-- The `normalized` CTE strips all four ONCE, so the CASE below only has
-- to match clean canonical paths. This also avoids calling url_decode()
-- dozens of times per row (it fails on trailing bare '%' anyway) --
-- replace() is used instead, which is safe and much faster in Athena.
-- ============================================================

WITH normalized AS (
    SELECT
        request_at,
        client_id,
        request_method,
        regexp_replace(
            regexp_replace(
                replace(replace(
                    -- (4) cut the query string: %3F (encoded) or literal ?
                    CASE
                        WHEN strpos(request_path, '%3F') > 0
                            THEN substr(request_path, 1, strpos(request_path, '%3F') - 1)
                        WHEN strpos(request_path, '?') > 0
                            THEN substr(request_path, 1, strpos(request_path, '?') - 1)
                        ELSE request_path
                    END,
                -- (1) decode %2F / %2f without url_decode (safe on bare '%')
                '%2F', '/'), '%2f', '/'),
            -- (2) collapse any run of slashes into one
            '/+', '/'),
        -- (3) drop the producer segment so it maps to the same endpoint
        --     (delete this line to keep producer traffic separate)
        '^/api/v1/producer/', '/api/v1/')
        AS path_clean
    FROM profile_requests
    WHERE request_at >= '2025-06-01'
      AND request_at <  '2026-08-13'
)

SELECT
    substring(request_at, 1, 10) AS usage_day,
    client_id,
    CASE
        -- ----------------------------------------------------------------
        -- Profile / identity
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/applications/%/profile/'
             AND request_method = 'POST'
            THEN 'Create profile'
        WHEN path_clean LIKE '/api/v1/applications/%/profile/'
             AND request_method = 'GET'
            THEN 'Get profile'
        WHEN path_clean LIKE '/api/v1/applications/%/profile/'
             AND request_method = 'PATCH'
            THEN 'Update profile'
        WHEN path_clean LIKE '/api/v1/applications/%/profile/'
            THEN 'Applications profile - Other method'
        WHEN path_clean LIKE '/api/v1/whoami/%'
            OR path_clean = '/api/v1/whoami/'
            THEN 'Current profile'
        WHEN path_clean LIKE '/api/v1/profile-by-custom-id/%'
            THEN 'Profile by custom ID'
        WHEN path_clean LIKE '/api/v1/profiles/%/widget-interactions/%'
            THEN 'Profile widget interactions'
        WHEN path_clean LIKE '/api/v1/profiles/%/reward-item-balances/%'
            THEN 'Reward item balances'
        WHEN path_clean = '/api/v1/profiles/'
            THEN 'Profile list'
        WHEN path_clean LIKE '/api/v1/profiles/%/'
            THEN 'Profile details'

        -- ----------------------------------------------------------------
        -- App-level endpoints
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/applications/%/segment-events/'
            THEN 'Segment events'
        WHEN path_clean LIKE '/api/v1/applications/%/bulk-widget-impression/'
            THEN 'Bulk widget impression'
        WHEN path_clean LIKE '/api/v1/applications/%/bulk-widget-answers/'
            THEN 'Bulk widget answers'
        WHEN path_clean LIKE '/api/v1/applications/%/validate-app/'
            THEN 'Validate app'
        WHEN path_clean LIKE '/api/v1/applications/%/text-quiz/%/choices/%/'
            THEN 'Interaction - Text quiz answer'

        -- ----------------------------------------------------------------
        -- Reactions
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/user-reactions-count/%'
            THEN 'Count user reactions'
        WHEN path_clean = '/api/v1/user-reactions/'
            THEN 'List user reactions'
        WHEN path_clean LIKE '/api/v1/user-reactions/%/'
            THEN 'User reaction detail'

        -- ----------------------------------------------------------------
        -- Blocked profiles / invoked actions
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/blocked-profile-ids/%'
            OR path_clean = '/api/v1/blocked-profile-ids/'
            THEN 'List blocked profiles'
        WHEN path_clean = '/api/v1/invoked-actions/'
            OR path_clean LIKE '/api/v1/invoked-actions%'
            THEN 'Invoked actions'
        WHEN path_clean = '/api/v1/batch-invoked-actions/'
            THEN 'Batch invoked actions'

        -- ----------------------------------------------------------------
        -- Chat
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/chatroom-messages/%'
            THEN 'Chat messages'
        WHEN path_clean LIKE '/api/v1/chat-rooms/%/chatroom-messages-count/'
            THEN 'Chat room message count'
        WHEN path_clean LIKE '/api/v1/chat-rooms/%/messages/'
            THEN 'Chat room messages'

        -- ----------------------------------------------------------------
        -- Quests & rewards
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/user-quests/%'
            THEN 'User quests'
        WHEN path_clean = '/api/v1/user-quest-task-progress/'
            THEN 'User quest task progress'
        WHEN path_clean = '/api/v1/batch-user-quest-task-progress/'
            THEN 'Batch user quest task progress'
        WHEN path_clean LIKE '/api/v1/user-quest-rewards/%'
            OR path_clean = '/api/v1/user-quest-rewards/'
            THEN 'User quest rewards'
        WHEN path_clean LIKE '/api/v1/reward-transactions/%'
            OR path_clean = '/api/v1/reward-transactions/'
            THEN 'Reward transactions'

        -- ----------------------------------------------------------------
        -- Leaderboard
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/leaderboard-views/%/'
            THEN 'Leaderboard views'

        -- ----------------------------------------------------------------
        -- Impressions (specific before general)
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/widget-impressions/rich-post/%'
            THEN 'Impression - Rich post'
        WHEN path_clean LIKE '/api/v1/widget-impressions/text-poll/%'
            THEN 'Impression - Text poll'
        WHEN path_clean LIKE '/api/v1/widget-impressions/text-quiz/%'
            THEN 'Impression - Text quiz'
        WHEN path_clean LIKE '/api/v1/widget-impressions/text-ask/%'
            THEN 'Impression - Text ask'
        WHEN path_clean LIKE '/api/v1/widget-impressions/cheer-meter/%'
            THEN 'Impression - Cheer meter'
        WHEN path_clean LIKE '/api/v1/widget-impressions/image-number-prediction-follow-up/%'
            THEN 'Impression - Number prediction follow-up'
        WHEN path_clean LIKE '/api/v1/widget-impressions/image-number-prediction/%'
            THEN 'Impression - Number prediction'
        WHEN path_clean LIKE '/api/v1/widget-impressions/image-poll/%'
            THEN 'Impression - Image poll'
        WHEN path_clean LIKE '/api/v1/widget-impressions/image-quiz/%'
            THEN 'Impression - Image quiz'
        WHEN path_clean LIKE '/api/v1/widget-impressions/emoji-slider/%'
            THEN 'Impression - Emoji slider'
        WHEN path_clean LIKE '/api/v1/widget-impressions/%'
            THEN 'Impression - Other'

        -- ----------------------------------------------------------------
        -- Interaction claims
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/widget-interaction-claims/text-prediction/%'
            THEN 'Interaction claim - Text prediction'
        WHEN path_clean LIKE '/api/v1/widget-interaction-claims/image-prediction/%'
            THEN 'Interaction claim - Image prediction'
        WHEN path_clean LIKE '/api/v1/widget-interaction-claims/image-number-prediction/%'
            THEN 'Interaction claim - Number prediction'
        WHEN path_clean LIKE '/api/v1/widget-interaction-claims/%'
            THEN 'Interaction claim - Other'

        -- ----------------------------------------------------------------
        -- Interactions (specific before general)
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/widget-interactions/text-poll/%/options/%/votes/'
            OR path_clean LIKE '/api/v1/widget-interactions/text-poll/%'
            THEN 'Interaction - Text poll vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/text-quiz/%'
            THEN 'Interaction - Text quiz answer'
        WHEN path_clean LIKE '/api/v1/widget-interactions/text-prediction-follow-up/%'
            THEN 'Interaction - Text prediction follow-up vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/text-prediction/%'
            THEN 'Interaction - Text prediction vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/cheer-meter/%'
            THEN 'Interaction - Cheer meter vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/image-number-prediction/%'
            THEN 'Interaction - Number prediction vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/image-prediction-follow-up/%'
            THEN 'Interaction - Image prediction follow-up vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/image-prediction/%'
            THEN 'Interaction - Image prediction vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/emoji-slider/%'
            THEN 'Interaction - Emoji slider vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/image-poll/%'
            THEN 'Interaction - Image poll vote'
        WHEN path_clean LIKE '/api/v1/widget-interactions/image-quiz/%'
            THEN 'Interaction - Image quiz answer'

        -- ----------------------------------------------------------------
        -- Text asks
        -- ----------------------------------------------------------------
        WHEN path_clean LIKE '/api/v1/text-asks/%/replies/'
            OR path_clean LIKE '/api/v1/text-ask-replies/%'
            THEN 'Text ask reply'

        ELSE path_clean
    END AS api_call,
    COUNT(*) AS request_count
FROM normalized
GROUP BY 1, 2, 3
ORDER BY 1, 2, 4 DESC