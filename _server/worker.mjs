import { dailyLeaderboard, leaderboardPath } from "./leaderboard.mjs";

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname === leaderboardPath) return dailyLeaderboard(request, env.DAILY_SCORES);
    return env.ASSETS.fetch(request);
  },
};
