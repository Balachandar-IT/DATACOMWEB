const allowedRanges = new Set([7, 30, 90]);

export function normalizeAnalyticsRange(value) {
  const parsed = Number.parseInt(String(value || "30"), 10);
  return allowedRanges.has(parsed) ? parsed : 30;
}

function rowsWithNumbers(rows, fields) {
  return rows.map((row) => {
    const next = { ...row };
    for (const field of fields) next[field] = Number(row[field] || 0);
    return next;
  });
}

function metricRow(row = {}) {
  return {
    sessions: Number(row.sessions || 0),
    visitors: Number(row.visitors || 0),
    pageViews: Number(row.page_views || 0),
    averageSessionSeconds: Math.round(Number(row.average_session_seconds || 0)),
    pagesPerSession: Number(Number(row.pages_per_session || 0).toFixed(2)),
    bounceRate: Number(Number(row.bounce_rate || 0).toFixed(1)),
  };
}

const sessionRollupSql = `
  WITH ranged AS (
    SELECT analytics_events.*,
           LAG(created_at) OVER (PARTITION BY session_id ORDER BY created_at) AS previous_event_at
    FROM analytics_events
    WHERE created_at >= $1::timestamptz
      AND created_at < $2::timestamptz
  ),
  scoped AS (
    SELECT ranged.*,
           COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id) AS visitor_id,
           session_id || ':' || SUM(
             CASE WHEN previous_event_at IS NULL OR created_at - previous_event_at >= INTERVAL '30 minutes' THEN 1 ELSE 0 END
           ) OVER (PARTITION BY session_id ORDER BY created_at) AS report_session_id
    FROM ranged
  ),
  sessions AS (
    SELECT report_session_id,
           MAX(visitor_id) AS visitor_id,
           MIN(created_at) AS started_at,
           MAX(created_at) AS ended_at,
           COUNT(*) FILTER (WHERE event_name = 'page_view')::int AS page_views,
           COALESCE(SUM(
             CASE
               WHEN event_name = 'page_exit'
                AND metadata_json ->> 'durationMs' ~ '^[0-9]+(\\.[0-9]+)?$'
               THEN LEAST((metadata_json ->> 'durationMs')::numeric, 1800000)
               ELSE 0
             END
           ), 0) AS reported_ms
    FROM scoped
    WHERE session_id IS NOT NULL
    GROUP BY report_session_id
  )
  SELECT COUNT(*)::int AS sessions,
         COUNT(DISTINCT visitor_id)::int AS visitors,
         COALESCE(SUM(page_views), 0)::int AS page_views,
         COALESCE(AVG(GREATEST(EXTRACT(EPOCH FROM ended_at - started_at), reported_ms / 1000)), 0) AS average_session_seconds,
         COALESCE(AVG(page_views), 0) AS pages_per_session,
         COALESCE(AVG(CASE WHEN page_views <= 1 THEN 1 ELSE 0 END) * 100, 0) AS bounce_rate
  FROM sessions`;

function rangeBounds(days, offset = 0) {
  const end = new Date(Date.now() - offset * days * 86400000);
  const start = new Date(end.getTime() - days * 86400000);
  return [start.toISOString(), end.toISOString()];
}

export async function buildAnalyticsReport(db, requestedDays) {
  const days = normalizeAnalyticsRange(requestedDays);
  const currentParams = rangeBounds(days);
  const previousParams = rangeBounds(days, 1);

  const [
    currentMetrics,
    previousMetrics,
    timeSeries,
    trafficSources,
    devices,
    locations,
    visitorTypes,
    topPages,
    pageDurations,
    topClicks,
    journeys,
    heatmap,
    blogPages,
    vitalSummary,
    vitalPages,
  ] = await Promise.all([
    db.query(sessionRollupSql, currentParams),
    db.query(sessionRollupSql, previousParams),
    db.query(
      `WITH days AS (
         SELECT generate_series(
           date_trunc('day', NOW()) - make_interval(days => $1::int - 1),
           date_trunc('day', NOW()),
           INTERVAL '1 day'
         ) AS day
       ),
       event_days AS (
         SELECT date_trunc('day', created_at) AS day,
                COUNT(DISTINCT CASE
                  WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                  ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD')
                END)::int AS sessions,
                COUNT(DISTINCT COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id))::int AS visitors,
                COUNT(*) FILTER (WHERE event_name = 'page_view')::int AS page_views
         FROM analytics_events
         WHERE created_at >= date_trunc('day', NOW()) - make_interval(days => $1::int - 1)
         GROUP BY date_trunc('day', created_at)
       )
       SELECT TO_CHAR(days.day, 'YYYY-MM-DD') AS label,
              COALESCE(event_days.sessions, 0)::int AS sessions,
              COALESCE(event_days.visitors, 0)::int AS visitors,
              COALESCE(event_days.page_views, 0)::int AS page_views
       FROM days
       LEFT JOIN event_days ON event_days.day = days.day
       ORDER BY days.day`,
      [days],
    ),
    db.query(
      `WITH first_touch AS (
         SELECT DISTINCT ON (report_session_id)
                report_session_id,
                COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id) AS visitor_id,
                COALESCE(
                  NULLIF(metadata_json ->> 'trafficSource', ''),
                  NULLIF(SPLIT_PART(REGEXP_REPLACE(metadata_json ->> 'referrer', '^https?://', ''), '/', 1), ''),
                  'Direct'
                ) AS label,
                COALESCE(NULLIF(metadata_json ->> 'trafficCategory', ''),
                  CASE WHEN COALESCE(metadata_json ->> 'referrer', '') = '' THEN 'Direct' ELSE 'Referral' END
                ) AS category
         FROM analytics_events
         CROSS JOIN LATERAL (
           SELECT CASE
             WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
             ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD')
           END AS report_session_id
         ) session_key
         WHERE created_at >= NOW() - make_interval(days => $1::int)
           AND session_id IS NOT NULL
         ORDER BY report_session_id, created_at ASC
       )
       SELECT label, category, COUNT(*)::int AS sessions,
              COUNT(DISTINCT visitor_id)::int AS visitors
       FROM first_touch
       GROUP BY label, category
       ORDER BY sessions DESC, label ASC
       LIMIT 20`,
      [days],
    ),
    db.query(
      `WITH session_device AS (
         SELECT DISTINCT ON (report_session_id) report_session_id, COALESCE(device_type, 'Unknown') AS label
         FROM analytics_events
         CROSS JOIN LATERAL (
           SELECT CASE WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                       ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD') END AS report_session_id
         ) session_key
         WHERE created_at >= NOW() - make_interval(days => $1::int)
         ORDER BY report_session_id, created_at ASC
       )
       SELECT label, COUNT(*)::int AS count
       FROM session_device GROUP BY label ORDER BY count DESC`,
      [days],
    ),
    db.query(
      `WITH session_location AS (
         SELECT DISTINCT ON (report_session_id) report_session_id, COALESCE(country, 'Unknown') AS label
         FROM analytics_events
         CROSS JOIN LATERAL (
           SELECT CASE WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                       ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD') END AS report_session_id
         ) session_key
         WHERE created_at >= NOW() - make_interval(days => $1::int)
         ORDER BY report_session_id, created_at ASC
       )
       SELECT label, COUNT(*)::int AS count
       FROM session_location GROUP BY label ORDER BY count DESC LIMIT 20`,
      [days],
    ),
    db.query(
      `WITH first_touch AS (
         SELECT DISTINCT ON (report_session_id) report_session_id,
                COALESCE(NULLIF(metadata_json ->> 'visitorType', ''), 'Unknown') AS label
         FROM analytics_events
         CROSS JOIN LATERAL (
           SELECT CASE WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                       ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD') END AS report_session_id
         ) session_key
         WHERE created_at >= NOW() - make_interval(days => $1::int)
         ORDER BY report_session_id, created_at ASC
       )
       SELECT label, COUNT(*)::int AS count
       FROM first_touch GROUP BY label ORDER BY count DESC`,
      [days],
    ),
    db.query(
      `SELECT COALESCE(page_path, '/') AS label,
              COUNT(*)::int AS views,
              COUNT(DISTINCT CASE
                WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD')
              END)::int AS sessions,
              COUNT(DISTINCT COALESCE(NULLIF(metadata_json ->> 'visitorId', ''), session_id))::int AS visitors
       FROM analytics_events
       WHERE created_at >= NOW() - make_interval(days => $1::int)
         AND event_name = 'page_view'
       GROUP BY COALESCE(page_path, '/')
       ORDER BY views DESC
       LIMIT 20`,
      [days],
    ),
    db.query(
      `SELECT COALESCE(page_path, '/') AS label,
              COALESCE(AVG(
                CASE WHEN metadata_json ->> 'durationMs' ~ '^[0-9]+(\\.[0-9]+)?$'
                     THEN LEAST((metadata_json ->> 'durationMs')::numeric, 1800000) / 1000
                     ELSE NULL END
              ), 0) AS average_seconds
       FROM analytics_events
       WHERE created_at >= NOW() - make_interval(days => $1::int)
         AND event_name = 'page_exit'
       GROUP BY COALESCE(page_path, '/')`,
      [days],
    ),
    db.query(
      `SELECT COALESCE(NULLIF(metadata_json ->> 'label', ''), NULLIF(metadata_json ->> 'href', ''), 'Unlabelled element') AS label,
              COALESCE(NULLIF(metadata_json ->> 'elementType', ''), 'Element') AS element_type,
              COUNT(*)::int AS count
       FROM analytics_events
       WHERE created_at >= NOW() - make_interval(days => $1::int)
         AND event_name = 'element_click'
       GROUP BY 1, 2
       ORDER BY count DESC
       LIMIT 15`,
      [days],
    ),
    db.query(
      `WITH paths AS (
         SELECT CASE WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                     ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD') END AS report_session_id,
                ARRAY_AGG(page_path ORDER BY created_at) FILTER (WHERE page_path IS NOT NULL) AS pages
         FROM analytics_events
         WHERE created_at >= NOW() - make_interval(days => $1::int)
           AND event_name = 'page_view'
         GROUP BY report_session_id
       )
       SELECT pages, COUNT(*)::int AS count
       FROM paths
       WHERE CARDINALITY(pages) > 0
       GROUP BY pages
       ORDER BY count DESC
       LIMIT 10`,
      [days],
    ),
    db.query(
      `WITH starts AS (
         SELECT CASE WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                     ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD') END AS report_session_id,
                MIN(created_at) AS started_at
         FROM analytics_events
         WHERE created_at >= NOW() - make_interval(days => $1::int)
         GROUP BY report_session_id
       )
       SELECT EXTRACT(DOW FROM started_at)::int AS day,
              EXTRACT(HOUR FROM started_at)::int AS hour,
              COUNT(*)::int AS count
       FROM starts
       GROUP BY 1, 2
       ORDER BY 1, 2`,
      [days],
    ),
    db.query(
      `SELECT COALESCE(page_path, '/') AS label,
              COUNT(*)::int AS views,
              COUNT(DISTINCT CASE
                WHEN COALESCE(metadata_json ->> 'visitorId', '') <> '' THEN session_id
                ELSE session_id || ':' || TO_CHAR(created_at, 'YYYY-MM-DD')
              END)::int AS sessions
       FROM analytics_events
       WHERE created_at >= NOW() - make_interval(days => $1::int)
         AND event_name = 'page_view'
         AND page_path LIKE '/post/%'
       GROUP BY COALESCE(page_path, '/')
       ORDER BY views DESC
       LIMIT 10`,
      [days],
    ),
    db.query(
      `WITH vitals AS (
         SELECT UPPER(metadata_json ->> 'metric') AS metric,
                (metadata_json ->> 'value')::numeric AS value
         FROM analytics_events
         WHERE created_at >= NOW() - make_interval(days => $1::int)
           AND event_name = 'web_vital'
           AND metadata_json ->> 'metric' IN ('LCP', 'INP', 'CLS', 'FCP', 'TTFB')
           AND metadata_json ->> 'value' ~ '^[0-9]+(\\.[0-9]+)?$'
       )
       SELECT metric, COUNT(*)::int AS samples,
              AVG(value) AS average,
              PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY value) AS p75
       FROM vitals GROUP BY metric ORDER BY metric`,
      [days],
    ),
    db.query(
      `WITH vitals AS (
         SELECT COALESCE(page_path, '/') AS page,
                UPPER(metadata_json ->> 'metric') AS metric,
                (metadata_json ->> 'value')::numeric AS value
         FROM analytics_events
         WHERE created_at >= NOW() - make_interval(days => $1::int)
           AND event_name = 'web_vital'
           AND metadata_json ->> 'metric' IN ('LCP', 'INP', 'CLS')
           AND metadata_json ->> 'value' ~ '^[0-9]+(\\.[0-9]+)?$'
       )
       SELECT page, metric, COUNT(*)::int AS samples,
              PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY value) AS p75
       FROM vitals GROUP BY page, metric ORDER BY samples DESC, page ASC
       LIMIT 50`,
      [days],
    ),
  ]);

  const durationByPage = new Map(pageDurations.rows.map((row) => [row.label, Number(row.average_seconds || 0)]));
  const pages = rowsWithNumbers(topPages.rows, ["views", "sessions", "visitors"]).map((row) => ({
    ...row,
    averageSeconds: Math.round(durationByPage.get(row.label) || 0),
  }));

  return {
    generatedAt: new Date().toISOString(),
    rangeDays: days,
    metrics: metricRow(currentMetrics.rows[0]),
    previousMetrics: metricRow(previousMetrics.rows[0]),
    timeSeries: rowsWithNumbers(timeSeries.rows, ["sessions", "visitors", "page_views"]).map((row) => ({
      label: row.label,
      sessions: row.sessions,
      visitors: row.visitors,
      pageViews: row.page_views,
    })),
    trafficSources: rowsWithNumbers(trafficSources.rows, ["sessions", "visitors"]),
    devices: rowsWithNumbers(devices.rows, ["count"]),
    locations: rowsWithNumbers(locations.rows, ["count"]),
    visitorTypes: rowsWithNumbers(visitorTypes.rows, ["count"]),
    topPages: pages,
    topClicks: rowsWithNumbers(topClicks.rows, ["count"]),
    journeys: journeys.rows.map((row) => ({
      pages: Array.isArray(row.pages) ? row.pages.slice(0, 4) : [],
      count: Number(row.count || 0),
    })),
    heatmap: rowsWithNumbers(heatmap.rows, ["day", "hour", "count"]),
    blogPages: rowsWithNumbers(blogPages.rows, ["views", "sessions"]),
    webVitals: vitalSummary.rows.map((row) => ({
      metric: row.metric,
      samples: Number(row.samples || 0),
      average: Number(Number(row.average || 0).toFixed(3)),
      p75: Number(Number(row.p75 || 0).toFixed(3)),
    })),
    webVitalPages: vitalPages.rows.map((row) => ({
      page: row.page,
      metric: row.metric,
      samples: Number(row.samples || 0),
      p75: Number(Number(row.p75 || 0).toFixed(3)),
    })),
  };
}
