# stayfeemath-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-usoftglobal-stayfeemath-mcp-caa5be0a/badge.svg)](https://www.tensorblock.co/mcp/servers/github-usoftglobal-stayfeemath-mcp-caa5be0a)

Open-source, zero-dependency **CLI & Model Context Protocol (MCP) server** for comparing 12-month Total Cost of Ownership (TCO) across **12 audited US & European Short-Term Rental (STR) PMS & Dynamic Pricing platforms**, calculating exact **Airbnb 15.5% / 16% Host-Only Fee** breakeven markups (`+14.79%` / `+15.48%`), cross-OTA parity pricing, direct booking ROI, and dynamic pricing breakeven.

Powered by the multi-currency, VAT-aware rate cards from **[StayFeeMath.com](https://stayfeemath.com/)**.

## Covered Platforms & Formulas (12 Vendors, 5 Currencies)

- **12 Audited STR Platforms**: Hospitable, Lodgify, OwnerRez, Guesty (Lite vs. 4th-listing Pro cliff), Hostaway, Smoobu (Prepaid vs. Flex 0.9% commission trap), Uplisting, Beds24, Avantio, Hostfully (Growth 1.85% stack vs. Pro), iGMS, and PriceLabs.
- **EU/UK VAT & Reverse-Charge Engine**: Models US, DE (19%), FR (20%), ES (21%), UK (20%), EU_OTHER, CA, and AU with automatic B2B reverse-charge vs. domestic invoice VAT rules.
- **Airbnb 15.5% / 16% Host-Only Fee & Cross-OTA Parity**: Computes exact parity nightly rates & cleaning fees across Airbnb Host-Only, Booking.com (`15% + payment fee`), Vrbo (`12%`), and Direct Booking (`PMS % + 2.9% Stripe`).
- **Direct Booking ROI & Dynamic Pricing Break-Even**: Compares PriceLabs flat tiered vs. 1% rev-share breakeven GBV alongside AirDNA Adapt, Smoobu DP, and Hospitable built-in DP.

## Quick Start (CLI)

Requires Node.js >= 20. Zero external runtime dependencies.

```bash
# Compare all 12 STR PMS platforms for 5 listings @ $3,500/mo GBV
npx stayfeemath-mcp compare --units 5 --gbv 3500 --direct-share 15

# Compare in EUR for a German host without a B2B VAT ID (19% VAT applied)
npx stayfeemath-mcp compare --units 4 --region DE --no-vat-id --currency EUR

# Calculate exact Airbnb 15.5% host-only fee markup & Cross-OTA parity rates
npx stayfeemath-mcp airbnb-fee --nightly 200 --nights 3 --cleaning 120 --json

# Calculate Direct Booking vs OTA commission ROI
npx stayfeemath-mcp direct-roi --shifted-gbv 5000 --ota-fee 15.5

# Compare PriceLabs flat vs 1% revenue-share breakeven
npx stayfeemath-mcp pricing-roi --units 5 --gbv 3500 --lift 8
```

## MCP Server Configuration

Add to **Claude Desktop**, **Cursor**, **Windsurf**, or any MCP-compatible client:

```json
{
  "mcpServers": {
    "stayfeemath": {
      "command": "npx",
      "args": ["-y", "stayfeemath-mcp"]
    }
  }
}
```

### Exposed MCP Tools

1. **`compare_str_pms_tco`** — Rank all 12 US & EU STR PMS platforms by 12-month all-in TCO with VAT reverse charge, add-ons, and 5 currencies (`USD`/`EUR`/`GBP`/`CAD`/`AUD`).
2. **`calculate_str_vendor_tco`** — Line-item monthly & annual TCO for a single vendor (supports Hospitable Basic/Premium, Smoobu Prepaid/Flex, PriceLabs flat/rev-share).
3. **`calculate_airbnb_host_fee_markup`** — Exact breakeven markup multiplier (`+14.79%` / `+15.48%`) and Cross-OTA parity pricing across Airbnb, Booking.com, Vrbo, and Direct Booking.
4. **`calculate_direct_booking_roi`** — Monthly/annual net savings and breakeven shifted GBV for direct booking websites.
5. **`calculate_dynamic_pricing_roi`** — PriceLabs flat vs. 1% rev-share breakeven GBV vs. AirDNA Adapt, Smoobu DP, and Hospitable built-in DP.
6. **`list_str_vendors`** — List all 12 audited STR platforms, native currencies, and supported regions.

## Interactive Web Calculators & Methodology

- Full interactive STR PMS TCO workbench: [https://stayfeemath.com/](https://stayfeemath.com/)
- 12-vendor comparison matrix: [https://stayfeemath.com/compare](https://stayfeemath.com/compare)
- Airbnb 15.5% Host-Only Fee calculator: [https://stayfeemath.com/calculators/airbnb-host-fee](https://stayfeemath.com/calculators/airbnb-host-fee)
- Direct Booking ROI calculator: [https://stayfeemath.com/calculators/direct-booking-roi](https://stayfeemath.com/calculators/direct-booking-roi)
- Dynamic Pricing ROI calculator: [https://stayfeemath.com/calculators/dynamic-pricing-roi](https://stayfeemath.com/calculators/dynamic-pricing-roi)
- Methodology & VAT documentation: [https://stayfeemath.com/methodology](https://stayfeemath.com/methodology)

## License

MIT © 2026 [StayFeeMath](https://stayfeemath.com/)
