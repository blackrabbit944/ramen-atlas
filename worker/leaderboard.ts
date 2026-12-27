// Rank public, addressable maps by distinct visited shops. Repeat visits cannot
// inflate the main score; ties favor the latest check-in, then username.
export const leaderboardSql = `
  SELECT u.username, u.image, COUNT(DISTINCT c.shop_id) AS visited
  FROM users u JOIN checkins c ON c.user_id = u.id
  WHERE LENGTH(u.username) BETWEEN 3 AND 30
    AND u.username NOT GLOB '*[^a-zA-Z0-9_]*'
  GROUP BY u.id, u.username
  ORDER BY visited DESC, MAX(c.created_at) DESC, u.username COLLATE NOCASE ASC
  LIMIT 5
`;
