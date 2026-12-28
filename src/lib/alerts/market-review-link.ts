// Select the research contract's event without preset orders or market-side actions.
// Path layout verified using Kalshi's read-only market links for the five core series.
export function kalshiReviewLink(asset: string, ticker: string): string | null {
  const match = /^KX(BTC|ETH|SOL|XRP|DOGE)15M-([0-9]{2}[A-Z]{3}[0-9]{6})-([0-9]{2})$/.exec(ticker);
  if (!match || match[1] !== asset) return null;
  const symbol = asset.toLowerCase();
  const series = `kx${symbol}15m`;
  const event = ticker.slice(0,-3).toLowerCase();
  return `https://kalshi.com/markets/${series}/${symbol}-15-min/${event}?marketTicker=${encodeURIComponent(ticker)}`;
}
