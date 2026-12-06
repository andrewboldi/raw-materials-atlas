// Port of src-tauri/src/stats.rs, over plain price arrays (ascending by date).

/** Minimum history points required to compute a meaningful Z-score. */
export const MIN_HISTORY_FOR_Z = 30;

/** Trading-days approximation of one year. Used to bound the lookback window. */
export const ONE_YEAR_DAYS = 252;

/** Z-score of the latest price against the trailing window of up to
 *  ONE_YEAR_DAYS points (inclusive of the latest); null if history is short or flat. */
export function zScore1y(prices: number[]): number | null {
  if (prices.length < MIN_HISTORY_FOR_Z) return null;
  const w = prices.length > ONE_YEAR_DAYS ? prices.slice(-ONE_YEAR_DAYS) : prices;
  const mean = w.reduce((a, b) => a + b, 0) / w.length;
  const variance = w.reduce((a, p) => a + (p - mean) ** 2, 0) / w.length;
  const std = Math.sqrt(variance);
  if (std <= 1e-12) return null;
  return (w[w.length - 1] - mean) / std;
}

/** Percent change from the previous point to the latest; null if < 2 points or prev is 0. */
export function changePct1d(prices: number[]): number | null {
  if (prices.length < 2) return null;
  const prev = prices[prices.length - 2];
  const last = prices[prices.length - 1];
  if (Math.abs(prev) <= 1e-12) return null;
  return ((last - prev) / prev) * 100;
}
