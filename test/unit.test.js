import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_STACK_INPUT,
  calculateAirbnbHostFee,
  calculateDirectBookingRoi,
  calculateDynamicPricingRoi,
  calculateOwnerRezBaseUsd,
  calculatePriceLabsFlatUsd,
  calculateVendorTco,
  compareStrPmsTco,
  listStrVendors,
} from "../src/engine.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = join(__dirname, "..", "bin", "cli.js");

test("contains all 12 audited US & EU STR PMS and dynamic pricing vendors", () => {
  const res = listStrVendors();
  assert.equal(res.count, 12);
});

test("5-unit benchmark matches 2026 audited rate cards (Hospitable Basic/Premium & OwnerRez)", () => {
  const hospBasic = calculateVendorTco("hospitable", DEFAULT_STACK_INPUT, {
    hospitableDirectMode: "basic",
  });
  assert.equal(hospBasic.stickerBaseMonthlyUsd, 91.52);
  assert.equal(hospBasic.pmsCommissionMonthlyUsd, 17.5);
  assert.equal(hospBasic.effectiveMonthlyYear1Usd, 109.02);

  const hospPrem = calculateVendorTco("hospitable", DEFAULT_STACK_INPUT, {
    hospitableDirectMode: "premium",
  });
  assert.equal(hospPrem.pmsCommissionMonthlyUsd, 122.5);
  assert.equal(hospPrem.effectiveMonthlyYear1Usd, 214.02);

  assert.equal(calculateOwnerRezBaseUsd(5), 88);
  assert.equal(calculatePriceLabsFlatUsd(5), 79.95);
  const ownerRez = calculateVendorTco("ownerrez", {
    ...DEFAULT_STACK_INPUT,
    needSms: true,
    needQuickBooks: true,
  });
  assert.equal(ownerRez.effectiveMonthlyYear1Usd, 235.95);
});

test("Airbnb 15.5% host-only fee exact breakeven markup is +14.79% and preserves legacy net payout", () => {
  const res = calculateAirbnbHostFee({
    nightlyRateUsd: 200,
    nights: 3,
    cleaningFeeUsd: 120,
    monthlyBookings: 8,
    regionMode: "standard_15_5",
  });
  assert.equal(res.breakevenMarkupPct, 14.79);
  assert.equal(res.legacyNetPayoutUsd, 698.4);
  assert.equal(res.verifiedNewNetPayoutUsd, 698.4);
  assert.equal(res.crossOtaParity.length, 4);
});

test("Guesty 4th-listing Lite->Pro cliff and Smoobu Flex 0.9% trap are flagged", () => {
  const guesty3 = calculateVendorTco("guesty", { ...DEFAULT_STACK_INPUT, units: 3 });
  const guesty4 = calculateVendorTco("guesty", { ...DEFAULT_STACK_INPUT, units: 4 });
  assert.equal(guesty3.isEstimatedQuote, false);
  assert.equal(guesty4.isEstimatedQuote, true);
  assert.ok(guesty4.warningFlag.includes("4th-listing"));

  const smoobuFlex = calculateVendorTco("smoobu", DEFAULT_STACK_INPUT, { smoobuPlan: "flex" });
  const smoobuPrepaid = calculateVendorTco("smoobu", DEFAULT_STACK_INPUT, { smoobuPlan: "prepaid" });
  assert.ok(smoobuFlex.effectiveMonthlyYear1Usd > smoobuPrepaid.effectiveMonthlyYear1Usd);
});

test("Direct booking ROI, dynamic pricing ROI, and multi-currency comparison work accurately", () => {
  const dir = calculateDirectBookingRoi({ monthlyShiftedGbvUsd: 5000, otaWeightedFeePct: 15.5 });
  assert.equal(dir.spreadPct, 12.6);
  assert.ok(dir.netSavingsAnnualUsd > 7000);

  const dp = calculateDynamicPricingRoi({ units: 5, gbvPerUnitMonthUsd: 3500, expectedRevLiftPct: 8 });
  assert.equal(dp.pricelabsFlatWins, true);
  assert.ok(dp.netAnnualGainWithPriceLabsUsd > 15000);

  const cmp = compareStrPmsTco({ units: 5, region: "DE", hasVatId: false, currency: "EUR" });
  assert.equal(cmp.count, 12);
  for (let i = 1; i < cmp.rankings.length; i++) {
    assert.ok(cmp.rankings[i].effectiveMonthlyYear1Usd >= cmp.rankings[i - 1].effectiveMonthlyYear1Usd);
  }
});

test("CLI --json and MCP stdio JSON-RPC 2.0 server work end-to-end", () => {
  const cli = spawnSync(
    process.execPath,
    [CLI_PATH, "airbnb-fee", "--nightly", "200", "--nights", "3", "--cleaning", "120", "--json"],
    { encoding: "utf8" }
  );
  assert.equal(cli.status, 0, cli.stderr);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.breakevenMarkupPct, 14.79);

  const reqs = [
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
    }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "calculate_airbnb_host_fee_markup",
        arguments: { nightlyRateUsd: 250, nights: 4, cleaningFeeUsd: 150 },
      },
    }),
  ].join("\n") + "\n";

  const mcp = spawnSync(process.execPath, [CLI_PATH, "mcp"], { input: reqs, encoding: "utf8" });
  assert.equal(mcp.status, 0, mcp.stderr);
  const lines = mcp.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].result.serverInfo.name, "stayfeemath-mcp");
  assert.equal(lines[1].result.tools.length, 6);
  assert.equal(lines[2].result.structuredContent.breakevenMarkupPct, 14.79);
});
