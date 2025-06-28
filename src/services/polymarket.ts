import axios from 'axios';

interface Market {
  id: number;
  question: string;
  slug: string;
  active: boolean;
  closed: boolean;
  volume: number;
  liquidity: number;
  outcome_prices: {
    yes: number;
    no: number;
  };
  end_date?: string;
  tags?: string[];
}

interface GammaMarket {
  id: number;
  slug: string;
  archived: boolean;
  active: boolean;
  closed: boolean;
  liquidity: number;
  volume: number;
  start_date?: string;
  end_date?: string;
}

interface OrderBookEntry {
  price: number;
  size: number;
}

interface OrderBook {
  bids: OrderBookEntry[];
  asks: OrderBookEntry[];
  market_id: string;
  asset_id: string;
}

interface TradeData {
  price: number;
  size: number;
  timestamp: number;
  side: 'BUY' | 'SELL';
  market_title: string;
  outcome: string;
}

interface MarketAnalysis {
  market_id: string;
  question: string;
  volume_24h: number;
  price_change_24h: number;
  liquidity_score: number;
  volatility: number;
  wash_trading_probability: number;
  recommendation: 'BUY' | 'SELL' | 'HOLD' | 'AVOID';
  confidence: number;
}

interface ArbitrageOpportunity {
  market_question: string;
  polymarket_price: number;
  external_price?: number;
  potential_profit: number;
  confidence: number;
  expiry: string;
}

export class PolymarketService {
  private readonly gammaApiUrl = 'https://gamma-api.polymarket.com';
  private readonly clobApiUrl = 'https://clob.polymarket.com';
  private readonly dataApiUrl = 'https://data-api.polymarket.com';

  async searchMarkets(query: string): Promise<Market[]> {
    try {
      // Get events that match our search query
      const eventsResponse = await axios.get(`${this.gammaApiUrl}/events`, {
        params: {
          limit: 20,
          active: true
        }
      });

      const events = eventsResponse.data;
      const markets: Market[] = [];

      // Filter events by search query
      const filteredEvents = events.filter((event: any) => {
        const title = (event.title || event.question || '').toLowerCase();
        const description = (event.description || '').toLowerCase();
        const tags = (event.tags || [])
          .filter((t: any) => t && typeof t === 'object' && t.label)
          .map((t: any) => t.label.toLowerCase());
        const searchLower = query.toLowerCase();
        
        return title.includes(searchLower) || 
               description.includes(searchLower) ||
               tags.some((tag: string) => tag.includes(searchLower));
      });

      // For each event, get market details
      for (const event of filteredEvents) {
        if (event.markets && event.markets.length > 0) {
          for (const market of event.markets) {
            try {
              // Markets are already full objects in the events API
              markets.push({
                id: market.id,
                question: market.question || event.title || 'Unknown',
                slug: market.slug || event.slug,
                active: event.active ?? true,
                closed: event.closed ?? false,
                volume: parseFloat(market.volume || 0),
                liquidity: parseFloat(market.liquidity || 0),
                outcome_prices: { yes: 0.5, no: 0.5 }, // Will get real prices later
                end_date: market.endDate || event.end_date,
                tags: (event.tags || []).map((t: any) => t.label || t)
              });
            } catch (error) {
              console.error(`Error processing market ${market.id}:`, error);
            }
          }
        }
      }

      return markets;
    } catch (error) {
      console.error('Error searching markets:', error);
      return [];
    }
  }

  async getMarketBySlug(slug: string): Promise<Market | null> {
    try {
      const response = await axios.get(`${this.gammaApiUrl}/events`, {
        params: {
          slug: slug
        }
      });

      if (response.data && response.data.length > 0) {
        const event = response.data[0];
        if (event.markets && event.markets.length > 0) {
          const marketId = event.markets[0];
          const marketData = await this.getMarketDetails(marketId);
          
          return {
            id: marketId,
            question: event.title || event.question || 'Unknown',
            slug: event.slug,
            active: event.active ?? true,
            closed: event.closed ?? false,
            volume: event.volume ?? 0,
            liquidity: event.liquidity ?? 0,
            outcome_prices: marketData?.outcome_prices || { yes: 0, no: 0 },
            end_date: event.end_date,
            tags: event.tags || []
          };
        }
      }
      return null;
    } catch (error) {
      console.error('Error fetching market by slug:', error);
      return null;
    }
  }

  async getOrderBook(marketId: string): Promise<OrderBook | null> {
    try {
      const response = await axios.get(`${this.clobApiUrl}/book`, {
        params: {
          token_id: marketId
        }
      });

      if (response.data) {
        return {
          bids: response.data.bids || [],
          asks: response.data.asks || [],
          market_id: marketId,
          asset_id: response.data.asset_id || marketId
        };
      }
      return null;
    } catch (error) {
      console.error('Error fetching order book:', error);
      return null;
    }
  }

  async getRecentTrades(marketId?: string, limit: number = 50): Promise<TradeData[]> {
    try {
      const params: any = {
        limit: Math.min(limit, 500),
        takerOnly: true
      };
      
      if (marketId) {
        params.market = marketId;
      }

      const response = await axios.get(`${this.dataApiUrl}/trades`, { params });

      if (response.data && Array.isArray(response.data)) {
        return response.data.map((trade: any) => ({
          price: parseFloat(trade.price || 0),
          size: parseFloat(trade.size || 0),
          timestamp: trade.timestamp || 0,
          side: trade.side || 'BUY',
          market_title: trade.title || 'Unknown Market',
          outcome: trade.outcome || 'Unknown'
        }));
      }
      return [];
    } catch (error) {
      console.error('Error fetching recent trades:', error);
      return [];
    }
  }

  async analyzeMarket(marketId: string): Promise<MarketAnalysis | null> {
    try {
      // Get market details
      const market = await this.getMarketDetails(marketId);
      if (!market) return null;

      // Get recent trades for analysis
      const trades = await this.getRecentTrades(marketId, 100);
      
      // Calculate metrics
      const volume24h = this.calculate24hVolume(trades);
      const priceChange24h = this.calculatePriceChange(trades);
      const volatility = this.calculateVolatility(trades);
      const washTradingProb = this.detectWashTrading(trades);
      
      // Generate recommendation
      const recommendation = this.generateRecommendation(
        market, 
        volume24h, 
        priceChange24h, 
        volatility, 
        washTradingProb
      );

      return {
        market_id: marketId,
        question: market.question || 'Unknown',
        volume_24h: volume24h,
        price_change_24h: priceChange24h,
        liquidity_score: this.calculateLiquidityScore(market),
        volatility: volatility,
        wash_trading_probability: washTradingProb,
        recommendation: recommendation.action,
        confidence: recommendation.confidence
      };
    } catch (error) {
      console.error('Error analyzing market:', error);
      return null;
    }
  }

  async findArbitrageOpportunities(limit: number = 10): Promise<ArbitrageOpportunity[]> {
    try {
      // Get active markets
      const markets = await this.searchMarkets(''); // Get all active markets
      const opportunities: ArbitrageOpportunity[] = [];

      for (const market of markets.slice(0, limit)) {
        // Check for pricing inefficiencies
        if (market.outcome_prices.yes + market.outcome_prices.no !== 1.0) {
          const discrepancy = Math.abs(1.0 - (market.outcome_prices.yes + market.outcome_prices.no));
          
          if (discrepancy > 0.02) { // 2% discrepancy threshold
            opportunities.push({
              market_question: market.question,
              polymarket_price: market.outcome_prices.yes,
              potential_profit: discrepancy * 100, // Percentage profit
              confidence: this.calculateOpportunityConfidence(market, discrepancy),
              expiry: market.end_date || 'Unknown'
            });
          }
        }
      }

      return opportunities.sort((a, b) => b.potential_profit - a.potential_profit);
    } catch (error) {
      console.error('Error finding arbitrage opportunities:', error);
      return [];
    }
  }

  async getMarketNews(query: string): Promise<any[]> {
    try {
      // This would integrate with news APIs to get relevant market-moving news
      // For now, return placeholder structure
      return [
        {
          headline: `Breaking: News related to "${query}"`,
          source: 'News API',
          timestamp: Date.now(),
          relevance_score: 0.8,
          sentiment: 'neutral',
          potential_impact: 'medium'
        }
      ];
    } catch (error) {
      console.error('Error fetching market news:', error);
      return [];
    }
  }

  async getTopMarkets(category?: string): Promise<Market[]> {
    try {
      const markets = await this.searchMarkets(category || '');
      
      // Sort by volume and liquidity
      return markets
        .sort((a, b) => (b.volume + b.liquidity) - (a.volume + a.liquidity))
        .slice(0, 20);
    } catch (error) {
      console.error('Error fetching top markets:', error);
      return [];
    }
  }

  // Private helper methods
  private async getMarketDetails(marketId: number): Promise<any> {
    try {
      // Try to get price information from CLOB API
      const priceResponse = await axios.get(`${this.clobApiUrl}/price`, {
        params: {
          token_id: marketId
        }
      });

      if (priceResponse.data) {
        return {
          outcome_prices: {
            yes: parseFloat(priceResponse.data.price || 0),
            no: 1 - parseFloat(priceResponse.data.price || 0)
          }
        };
      }
    } catch (error) {
      // Fallback to gamma markets API
      try {
        const marketResponse = await axios.get(`${this.gammaApiUrl}/markets`, {
          params: {
            id: marketId
          }
        });

        if (marketResponse.data && marketResponse.data.length > 0) {
          return marketResponse.data[0];
        }
      } catch (innerError) {
        console.error('Error fetching market details:', innerError);
      }
    }
    return null;
  }

  private calculate24hVolume(trades: TradeData[]): number {
    const oneDayAgo = Date.now() / 1000 - 86400;
    return trades
      .filter(trade => trade.timestamp >= oneDayAgo)
      .reduce((sum, trade) => sum + (trade.price * trade.size), 0);
  }

  private calculatePriceChange(trades: TradeData[]): number {
    if (trades.length < 2) return 0;
    
    const oneDayAgo = Date.now() / 1000 - 86400;
    const recentTrades = trades.filter(trade => trade.timestamp >= oneDayAgo);
    
    if (recentTrades.length < 2) return 0;
    
    const oldestPrice = recentTrades[recentTrades.length - 1].price;
    const newestPrice = recentTrades[0].price;
    
    return ((newestPrice - oldestPrice) / oldestPrice) * 100;
  }

  private calculateVolatility(trades: TradeData[]): number {
    if (trades.length < 2) return 0;
    
    const prices = trades.map(t => t.price);
    const mean = prices.reduce((sum, price) => sum + price, 0) / prices.length;
    const variance = prices.reduce((sum, price) => sum + Math.pow(price - mean, 2), 0) / prices.length;
    
    return Math.sqrt(variance) / mean; // Coefficient of variation
  }

  private detectWashTrading(trades: TradeData[]): number {
    // Simple wash trading detection based on patterns
    if (trades.length < 10) return 0;
    
    let suspiciousPatterns = 0;
    const priceGroups = new Map<number, number>();
    
    // Group trades by price
    trades.forEach(trade => {
      const roundedPrice = Math.round(trade.price * 100) / 100;
      priceGroups.set(roundedPrice, (priceGroups.get(roundedPrice) || 0) + 1);
    });
    
    // Check for repeated identical prices (potential wash trading)
    priceGroups.forEach(count => {
      if (count > trades.length * 0.1) { // More than 10% of trades at same price
        suspiciousPatterns++;
      }
    });
    
    return Math.min(suspiciousPatterns / 5, 1); // Normalize to 0-1 scale
  }

  private calculateLiquidityScore(market: any): number {
    // Simple liquidity scoring based on volume and spread
    const volumeScore = Math.min(market.volume / 1000000, 1); // Normalize to 1M volume
    const liquidityScore = Math.min(market.liquidity / 500000, 1); // Normalize to 500K liquidity
    
    return (volumeScore + liquidityScore) / 2;
  }

  private generateRecommendation(
    market: any, 
    volume24h: number, 
    priceChange24h: number, 
    volatility: number, 
    washTradingProb: number
  ): { action: 'BUY' | 'SELL' | 'HOLD' | 'AVOID', confidence: number } {
    
    // Avoid markets with high wash trading probability
    if (washTradingProb > 0.7) {
      return { action: 'AVOID', confidence: 0.9 };
    }
    
    // Low confidence if very low volume
    if (volume24h < 1000) {
      return { action: 'HOLD', confidence: 0.3 };
    }
    
    // High volatility with positive price change might indicate buying opportunity
    if (volatility > 0.1 && priceChange24h > 5) {
      return { action: 'BUY', confidence: 0.7 };
    }
    
    // Negative price change with high volume might indicate selling opportunity
    if (priceChange24h < -5 && volume24h > 10000) {
      return { action: 'SELL', confidence: 0.6 };
    }
    
    return { action: 'HOLD', confidence: 0.5 };
  }

  private calculateOpportunityConfidence(market: Market, discrepancy: number): number {
    const volumeScore = Math.min(market.volume / 100000, 1);
    const liquidityScore = Math.min(market.liquidity / 50000, 1);
    const discrepancyScore = Math.min(discrepancy * 10, 1);
    
    return (volumeScore + liquidityScore + discrepancyScore) / 3;
  }

  formatMarketInfo(market: Market): string {
    const yesPrice = market.outcome_prices?.yes || 0;
    const noPrice = market.outcome_prices?.no || 0;
    
    return `
**${market.question}**
- YES: ${(yesPrice * 100).toFixed(1)}% ($${yesPrice.toFixed(3)})
- NO: ${(noPrice * 100).toFixed(1)}% ($${noPrice.toFixed(3)})
- Volume: $${market.volume.toLocaleString()}
- Status: ${market.active ? 'Active' : 'Inactive'} ${market.closed ? '(Closed)' : ''}
${market.end_date ? `- Ends: ${new Date(market.end_date).toLocaleDateString()}` : ''}
`.trim();
  }

  formatMarketAnalysis(analysis: MarketAnalysis): string {
    return `
**Market Analysis: ${analysis.question}**

📊 **Key Metrics:**
- 24h Volume: $${analysis.volume_24h.toLocaleString()}
- 24h Price Change: ${analysis.price_change_24h.toFixed(2)}%
- Volatility: ${(analysis.volatility * 100).toFixed(2)}%
- Liquidity Score: ${(analysis.liquidity_score * 100).toFixed(1)}/100

🚨 **Risk Assessment:**
- Wash Trading Probability: ${(analysis.wash_trading_probability * 100).toFixed(1)}%

💡 **Recommendation:** ${analysis.recommendation}
- Confidence: ${(analysis.confidence * 100).toFixed(1)}%

${analysis.wash_trading_probability > 0.5 ? '⚠️ **WARNING:** High wash trading detected. Exercise caution.' : ''}
`.trim();
  }

  formatArbitrageOpportunities(opportunities: ArbitrageOpportunity[]): string {
    if (opportunities.length === 0) {
      return "No arbitrage opportunities found at this time.";
    }

    let result = "🔥 **Arbitrage Opportunities Found:**\n\n";
    
    opportunities.slice(0, 5).forEach((opp, index) => {
      result += `**${index + 1}. ${opp.market_question}**
- Current Price: $${opp.polymarket_price.toFixed(3)}
- Potential Profit: ${opp.potential_profit.toFixed(2)}%
- Confidence: ${(opp.confidence * 100).toFixed(1)}%
- Expires: ${opp.expiry}

`;
    });

    return result.trim();
  }
} 