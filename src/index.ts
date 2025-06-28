#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  CallToolRequest,
} from '@modelcontextprotocol/sdk/types.js';
import { PolymarketService } from './services/polymarket.js';

// Initialize services
const polymarket = new PolymarketService();

// Create MCP Server
const server = new Server({
  name: 'polymarket-mcp',
  version: '2.0.0',
}, {
  capabilities: {
    tools: {},
  },
});

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'search_markets',
        description: 'Search for prediction markets by keyword or topic',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search term for markets (e.g., "election", "crypto", "sports")',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_market_info',
        description: 'Get detailed information about a specific market by slug',
        inputSchema: {
          type: 'object',
          properties: {
            slug: {
              type: 'string',
              description: 'Market slug identifier',
            },
          },
          required: ['slug'],
        },
      },
      {
        name: 'analyze_market',
        description: 'Get comprehensive market analysis including wash trading detection, volatility, and trading recommendations',
        inputSchema: {
          type: 'object',
          properties: {
            market_id: {
              type: 'string',
              description: 'Market ID to analyze',
            },
          },
          required: ['market_id'],
        },
      },
      {
        name: 'find_arbitrage_opportunities',
        description: 'Scan for arbitrage opportunities and pricing inefficiencies across markets',
        inputSchema: {
          type: 'object',
          properties: {
            limit: {
              type: 'number',
              description: 'Maximum number of markets to analyze (default: 10)',
              default: 10,
            },
          },
          required: [],
        },
      },
      {
        name: 'get_order_book',
        description: 'Get real-time order book data for a specific market',
        inputSchema: {
          type: 'object',
          properties: {
            market_id: {
              type: 'string',
              description: 'Market ID to get order book for',
            },
          },
          required: ['market_id'],
        },
      },
      {
        name: 'get_recent_trades',
        description: 'Get recent trade history across all markets or a specific market',
        inputSchema: {
          type: 'object',
          properties: {
            market_id: {
              type: 'string',
              description: 'Optional market ID to filter trades (leave empty for all markets)',
            },
            limit: {
              type: 'number',
              description: 'Number of trades to retrieve (max 500, default: 50)',
              default: 50,
            },
          },
          required: [],
        },
      },
      {
        name: 'get_top_markets',
        description: 'Get top markets by volume and activity, optionally filtered by category',
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              description: 'Optional category filter (e.g., "politics", "crypto", "sports")',
            },
          },
          required: [],
        },
      },
      {
        name: 'get_market_news',
        description: 'Get news and events that might impact market outcomes',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search term for relevant news',
            },
          },
          required: ['query'],
        },
      },
    ],
  };
});

// Handle tools/call request
server.setRequestHandler(CallToolRequestSchema, async (request: CallToolRequest) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'search_markets': {
        const { query } = args as { query: string };
        
        const markets = await polymarket.searchMarkets(query);
        
        if (markets.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: `No markets found for "${query}". Try a different search term.`,
              },
            ],
            isError: false,
          };
        }

        const formattedResults = markets
          .slice(0, 10)
          .map((market) => polymarket.formatMarketInfo(market))
          .join('\n\n---\n\n');

        return {
          content: [
            {
              type: 'text',
              text: `Found ${markets.length} markets for "${query}":\n\n${formattedResults}`,
            },
          ],
          isError: false,
        };
      }

      case 'get_market_info': {
        const { slug } = args as { slug: string };
        
        const market = await polymarket.getMarketBySlug(slug);
        
        if (!market) {
          return {
            content: [
              {
                type: 'text',
                text: `Market with slug "${slug}" not found.`,
              },
            ],
            isError: false,
          };
        }

        return {
          content: [
            {
              type: 'text',
              text: polymarket.formatMarketInfo(market),
            },
          ],
          isError: false,
        };
      }

      case 'analyze_market': {
        const { market_id } = args as { market_id: string };
        
        const analysis = await polymarket.analyzeMarket(market_id);
        
        if (!analysis) {
          return {
            content: [
              {
                type: 'text',
                text: `Could not analyze market "${market_id}". Market may not exist or data unavailable.`,
              },
            ],
            isError: false,
          };
        }

        return {
          content: [
            {
              type: 'text',
              text: polymarket.formatMarketAnalysis(analysis),
            },
          ],
          isError: false,
        };
      }

      case 'find_arbitrage_opportunities': {
        const { limit = 10 } = args as { limit?: number };
        
        const opportunities = await polymarket.findArbitrageOpportunities(limit);
        
        return {
          content: [
            {
              type: 'text',
              text: polymarket.formatArbitrageOpportunities(opportunities),
            },
          ],
          isError: false,
        };
      }

      case 'get_order_book': {
        const { market_id } = args as { market_id: string };
        
        const orderBook = await polymarket.getOrderBook(market_id);
        
        if (!orderBook) {
          return {
            content: [
              {
                type: 'text',
                text: `Could not retrieve order book for market "${market_id}".`,
              },
            ],
            isError: false,
          };
        }

        const bidsText = orderBook.bids.slice(0, 5)
          .map(bid => `$${bid.price.toFixed(3)} x ${bid.size}`)
          .join('\n');
        
        const asksText = orderBook.asks.slice(0, 5)
          .map(ask => `$${ask.price.toFixed(3)} x ${ask.size}`)
          .join('\n');

        return {
          content: [
            {
              type: 'text',
              text: `📈 **Order Book for Market ${market_id}**\n\n**🟢 Top Bids (Buy Orders):**\n${bidsText || 'No bids'}\n\n**🔴 Top Asks (Sell Orders):**\n${asksText || 'No asks'}`,
            },
          ],
          isError: false,
        };
      }

      case 'get_recent_trades': {
        const { market_id, limit = 50 } = args as { market_id?: string; limit?: number };
        
        const trades = await polymarket.getRecentTrades(market_id, limit);
        
        if (trades.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: market_id ? `No recent trades found for market ${market_id}.` : 'No recent trades found.',
              },
            ],
            isError: false,
          };
        }

        const tradesText = trades.slice(0, 10).map(trade => 
          `${trade.side} ${trade.size} @ $${trade.price.toFixed(3)} - ${trade.market_title} (${trade.outcome})`
        ).join('\n');

        return {
          content: [
            {
              type: 'text',
              text: `💹 **Recent Trades** ${market_id ? `for Market ${market_id}` : '(All Markets)'}:\n\n${tradesText}`,
            },
          ],
          isError: false,
        };
      }

      case 'get_top_markets': {
        const { category } = args as { category?: string };
        
        const markets = await polymarket.getTopMarkets(category);
        
        if (markets.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: category ? `No markets found in category "${category}".` : 'No markets found.',
              },
            ],
            isError: false,
          };
        }

        const formattedResults = markets
          .slice(0, 10)
          .map((market) => polymarket.formatMarketInfo(market))
          .join('\n\n---\n\n');

        return {
          content: [
            {
              type: 'text',
              text: `🔥 **Top Markets** ${category ? `in "${category}"` : ''}:\n\n${formattedResults}`,
            },
          ],
          isError: false,
        };
      }

      case 'get_market_news': {
        const { query } = args as { query: string };
        
        const news = await polymarket.getMarketNews(query);
        
        if (news.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: `No news found for "${query}".`,
              },
            ],
            isError: false,
          };
        }

        const newsText = news.map(item => 
          `📰 **${item.headline}**\nSource: ${item.source} | Impact: ${item.potential_impact} | Sentiment: ${item.sentiment}`
        ).join('\n\n');

        return {
          content: [
            {
              type: 'text',
              text: `📰 **Market News for "${query}":**\n\n${newsText}`,
            },
          ],
          isError: false,
        };
      }

      default:
        return {
          content: [
            {
              type: 'text',
              text: `Unknown tool: ${name}`,
            },
          ],
          isError: true,
        };
    }
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
        },
      ],
      isError: true,
    };
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
}); 