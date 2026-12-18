#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CURRENCY_SYMBOLS,
  calculateAirbnbHostFee,
  calculateDirectBookingRoi,
  calculateDynamicPricingRoi,
  calculateVendorTco,
  compareStrPmsTco,
  listStrVendors,
} from "../src/engine.js";
import { startStdioMcpServer } from "../src/mcp-server.js";
import { MCP_TOOLS, dispatchToolCall } from "../src/tools.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function asBool(v, defaultVal = false) {
  if (v === undefined) return defaultVal;
  if (v === true) return true;
  if (typeof v === "string") return ["1", "true", "yes"].includes(v.toLowerCase());
  return false;
}

function formatTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? "").length))
  );
  const line = (cols) => cols.map((c, i) => String(c ?? "").padEnd(widths[i])).join("  ");
  return [line(headers), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

function buildStackFromFlags(flags) {
  const out = {};
  if (flags.units !== undefined) out.units = Number(flags.units);
  if (flags.gbv !== undefined) out.gbvPerUnitMonthUsd = Number(flags.gbv);
  if (flags["direct-share"] !== undefined) out.directSharePct = Number(flags["direct-share"]);
  if (flags.billing !== undefined) out.billing = String(flags.billing);
  if (flags["no-dp"]) out.needDynamicPricing = false;
  if (flags["no-direct"]) out.needDirectSite = false;
  if (flags["owner-statements"]) out.needOwnerStatements = true;
  if (flags.sms) out.needSms = true;
  if (flags.quickbooks) out.needQuickBooks = true;
  if (flags.region !== undefined) out.region = String(flags.region).toUpperCase();
  if (flags["no-vat-id"]) out.hasVatId = false;
  if (flags["include-stripe"]) out.includeStripeGatewayFee = true;
  if (flags.currency !== undefined) out.currency = String(flags.currency).toUpperCase();
  return out;
}

function printHelp() {
  console.log(`${pkg.name} v${pkg.version} — Short-Term Rental (STR) PMS TCO & Airbnb 15.5% Fee CLI & MCP Server
Backed by https://stayfeemath.com/

Usage:
  stayfeemath-mcp                         Start stdio MCP server (default)
  stayfeemath-mcp mcp                     Start stdio MCP server
  stayfeemath-mcp compare [options]       Compare 12-month TCO across 12 US & EU STR PMS platforms
  stayfeemath-mcp calc [options]          Detailed line-item TCO for a single STR PMS vendor
  stayfeemath-mcp airbnb-fee [options]    Calculate Airbnb 15.5%/16% Host-Only Fee markup & Cross-OTA parity
  stayfeemath-mcp direct-roi [options]    Calculate Direct Booking vs. OTA commission ROI
  stayfeemath-mcp pricing-roi [options]   Compare PriceLabs flat vs 1% rev-share & dynamic pricing ROI
  stayfeemath-mcp vendors [options]       List all 12 audited STR PMS & dynamic pricing platforms

Options:
  --vendor <slug>         Vendor slug (hospitable, lodgify, ownerrez, guesty, hostaway, smoobu, ...)
  --units <n>             Active STR listings (default: 5)
  --gbv <usd>             Monthly GBV per unit USD (default: 3500)
  --direct-share <pct>    Direct booking share % (default: 10)
  --billing <cycle>       annual (default) | monthly
  --region <code>         US (default) | DE | FR | ES | UK | EU_OTHER | CA | AU
  --currency <code>       USD (default) | EUR | GBP | CAD | AUD
  --no-dp --no-direct --no-vat-id --owner-statements --sms --quickbooks --include-stripe
  --nightly <usd>         Airbnb nightly rate USD (default: 200, for airbnb-fee)
  --nights <n>            Stay length nights (default: 3, for airbnb-fee)
  --cleaning <usd>        Cleaning fee USD (default: 120, for airbnb-fee)
  --bookings <n>          Monthly bookings (default: 8, for airbnb-fee)
  --latam                 Use 16% LATAM host-only fee instead of 15.5%
  --shifted-gbv <usd>     Monthly GBV shifted to direct bookings (default: 5000, for direct-roi)
  --lift <pct>            Expected dynamic pricing revenue lift % (default: 8, for pricing-roi)
  --json                  Output machine-readable JSON
  --help, -h              Show this help message
  --version, -v           Show version
`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "mcp" || args[0] === "serve" || args[0] === "--mcp") {
    startStdioMcpServer({
      name: pkg.name,
      version: pkg.version,
      tools: MCP_TOOLS,
      callTool: dispatchToolCall,
    });
    return;
  }

  if (args.includes("--help") || args.includes("-h") || args[0] === "help") {
    printHelp();
    return;
  }

  if (args.includes("--version") || args.includes("-v")) {
    console.log(pkg.version);
    return;
  }

  const cmd = args[0];
  const { flags, positionals } = parseFlags(args.slice(1));
  const wantJson = asBool(flags.json);
  const stackInput = buildStackFromFlags(flags);

  try {
    if (cmd === "compare") {
      const vendors =
        typeof flags.vendors === "string"
          ? flags.vendors.split(",").map((s) => s.trim()).filter(Boolean)
          : null;
      const result = compareStrPmsTco(stackInput, vendors);
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        const sym = CURRENCY_SYMBOLS[result.input.currency] || "$";
        console.log(
          `STR PMS 12-Month TCO Ranking — ${result.input.units} listings @ $${result.input.gbvPerUnitMonthUsd}/unit/mo (${result.input.region}, ${result.input.currency})`
        );
        console.log(
          formatTable(
            ["#", "Platform", "Recommended Tier", `Y1/mo (${result.input.currency})`, `12M (${result.input.currency})`, "Flag"],
            result.rankings.map((r) => [
              r.rank,
              r.vendorName,
              r.recommendedTier,
              `${sym}${r.effectiveMonthlyYear1Display.toFixed(2)}`,
              `${sym}${r.total12MonthDisplay.toLocaleString("en-US")}`,
              r.warningFlag || "",
            ])
          )
        );
        console.log(`\nSource: ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "calc") {
      const vendor = String(flags.vendor ?? positionals[0] ?? "hospitable");
      const result = calculateVendorTco(vendor, stackInput, {
        hospitableDirectMode: flags["hospitable-mode"],
        smoobuPlan: flags["smoobu-plan"],
        pricelabsMode: flags["pricelabs-mode"],
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`${result.vendorName} — ${result.recommendedTier}`);
        for (const item of result.lineItems) {
          console.log(`  - ${item.label}: $${item.monthlyUsd.toFixed(2)}/mo`);
        }
        console.log(`  VAT Treatment:     ${result.vatNote}`);
        console.log(`  Effective Year-1:  $${result.effectiveMonthlyYear1Usd.toFixed(2)}/mo ($${result.total12MonthUsd.toFixed(2)}/yr)`);
        if (result.warningFlag) console.log(`  Warning:           ${result.warningFlag}`);
        console.log(`  Reference:         ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "airbnb-fee") {
      const result = calculateAirbnbHostFee({
        nightlyRateUsd: flags.nightly !== undefined ? Number(flags.nightly) : 200,
        nights: flags.nights !== undefined ? Number(flags.nights) : 3,
        cleaningFeeUsd: flags.cleaning !== undefined ? Number(flags.cleaning) : 120,
        monthlyBookings: flags.bookings !== undefined ? Number(flags.bookings) : 8,
        regionMode: flags.latam ? "latam_16" : "standard_15_5",
        bookingComPaymentFeePct: flags["bdc-pay"] !== undefined ? Number(flags["bdc-pay"]) : 1.5,
        directPmsFeePct: flags["direct-pms-fee"] !== undefined ? Number(flags["direct-pms-fee"]) : 0,
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Airbnb ${(result.hostOnlyRate * 100).toFixed(1)}% Host-Only Fee Breakeven Markup: +${result.breakevenMarkupPct.toFixed(2)}% (x${result.breakevenMarkupMultiplier})`);
        console.log(`  Legacy Net Payout (3%):     $${result.legacyNetPayoutUsd.toFixed(2)}`);
        console.log(`  Unadjusted Annual Loss:     -$${result.unadjustedAnnualLossUsd.toFixed(2)}/yr (${result.unadjustedNetDropPct}%)`);
        console.log(`  New Parity Nightly / Clean: $${result.newNightlyRateUsd.toFixed(2)} / $${result.newCleaningFeeUsd.toFixed(2)} -> Net $${result.verifiedNewNetPayoutUsd.toFixed(2)}`);
        console.log("");
        console.log(
          formatTable(
            ["Channel", "Fee Structure", "Total %", "Req Nightly", "Req Gross", "Host Net"],
            result.crossOtaParity.map((r) => [
              r.channel,
              r.feeStructure,
              `${r.totalFeePct}%`,
              `$${r.requiredNightlyUsd.toFixed(2)}`,
              `$${r.requiredGrossUsd.toFixed(2)}`,
              `$${r.hostNetPayoutUsd.toFixed(2)}`,
            ])
          )
        );
        console.log(`\nReference: ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "direct-roi") {
      const result = calculateDirectBookingRoi({
        monthlyShiftedGbvUsd: flags["shifted-gbv"] !== undefined ? Number(flags["shifted-gbv"]) : 5000,
        otaWeightedFeePct: flags["ota-fee"] !== undefined ? Number(flags["ota-fee"]) : 15.5,
        pmsDirectFeePct: flags["pms-direct-fee"] !== undefined ? Number(flags["pms-direct-fee"]) : 0,
        cardProcessingPct: flags["card-fee"] !== undefined ? Number(flags["card-fee"]) : 2.9,
        websiteAddonMonthlyUsd: flags["web-addon"] !== undefined ? Number(flags["web-addon"]) : 29,
        pmsTotalMonthlyUsd: flags["pms-total"] !== undefined ? Number(flags["pms-total"]) : 235.95,
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Direct Booking ROI (Spread: ${result.spreadPct}%)`);
        console.log(`  Monthly Net Savings:   $${result.netSavingsMonthlyUsd.toFixed(2)}/mo ($${result.netSavingsAnnualUsd.toFixed(2)}/yr)`);
        console.log(`  Breakeven Shifted GBV: $${result.breakevenShiftedGbvUsd.toFixed(2)}/mo`);
        console.log(`  Net After Full PMS/yr: $${result.netAfterEntirePmsAnnualUsd.toFixed(2)}/yr`);
        console.log(`  Reference:             ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "pricing-roi") {
      const result = calculateDynamicPricingRoi({
        units: flags.units !== undefined ? Number(flags.units) : 5,
        gbvPerUnitMonthUsd: flags.gbv !== undefined ? Number(flags.gbv) : 3500,
        expectedRevLiftPct: flags.lift !== undefined ? Number(flags.lift) : 8,
      });
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Dynamic Pricing Break-Even — Total Monthly GBV $${result.totalMonthlyGbvUsd.toLocaleString("en-US")}`);
        console.log(`  PriceLabs Flat vs 1%:  $${result.pricelabsFlatMonthlyUsd}/mo vs $${result.pricelabsRevShareMonthlyUsd}/mo (${result.pricelabsFlatWins ? "Flat wins" : "1% rev-share wins"})`);
        console.log(`  Breakeven GBV/unit:    $${result.pricelabsBreakevenGbvPerUnitUsd.toFixed(2)}/mo`);
        console.log(`  Est. Annual Net Gain:  $${result.netAnnualGainWithPriceLabsUsd.toLocaleString("en-US")}/yr`);
        console.log(`  Reference:             ${result.sourceUrl}`);
      }
      return;
    }

    if (cmd === "vendors") {
      const result = listStrVendors(typeof flags.category === "string" ? flags.category : "all");
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Audited STR PMS & Pricing Vendors (${result.count}, updated ${result.updatedAt})`);
        console.log(
          formatTable(
            ["Slug", "Platform", "Category", "HQ", "Currency", "Min Units"],
            result.vendors.map((v) => [
              v.slug,
              v.name,
              v.category,
              v.hqCountry,
              v.nativeCurrency,
              v.minUnits,
            ])
          )
        );
        console.log(`\nReference: ${result.sourceUrl}`);
      }
      return;
    }

    console.error(`Unknown command: ${cmd}. Run "stayfeemath-mcp --help" for usage.`);
    process.exit(1);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main();
