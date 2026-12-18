import {
  calculateAirbnbHostFee,
  calculateDirectBookingRoi,
  calculateDynamicPricingRoi,
  calculateVendorTco,
  compareStrPmsTco,
  listStrVendors,
} from "./engine.js";

const STACK_PROPERTIES = {
  units: { type: "number", description: "Number of active short-term rental listings (1–200). Default: 5." },
  gbvPerUnitMonthUsd: { type: "number", description: "Average monthly gross booking value (GBV) per unit in USD. Default: 3500." },
  directSharePct: { type: "number", description: "Share of bookings arriving via direct booking website (0–100). Default: 10." },
  billing: { type: "string", enum: ["annual", "monthly"], description: "Billing cycle. Default: annual." },
  needDynamicPricing: { type: "boolean", description: "Include dynamic pricing tool (PriceLabs or built-in). Default: true." },
  needDirectSite: { type: "boolean", description: "Include direct booking website module. Default: true." },
  needOwnerStatements: { type: "boolean", description: "Require co-host/owner accounting statements. Default: false." },
  needSms: { type: "boolean", description: "Include SMS messaging add-on (affects OwnerRez). Default: false." },
  needQuickBooks: { type: "boolean", description: "Include QuickBooks sync add-on. Default: false." },
  region: { type: "string", enum: ["US", "DE", "FR", "ES", "UK", "EU_OTHER", "CA", "AU"], description: "Host tax region for VAT / reverse-charge rules. Default: US." },
  hasVatId: { type: "boolean", description: "Valid EU/UK B2B VAT ID for 0% cross-border reverse charge. Default: true." },
  includeStripeGatewayFee: { type: "boolean", description: "Include 2.9% + $0.30 Stripe gateway cost on direct bookings. Default: false." },
  currency: { type: "string", enum: ["USD", "EUR", "GBP", "CAD", "AUD"], description: "Display currency. Default: USD." },
};

export const MCP_TOOLS = [
  {
    name: "compare_str_pms_tco",
    description:
      "Compare true 12-month & monthly all-in TCO across 12 US & EU short-term rental (STR) PMS & dynamic pricing platforms (Hospitable, Lodgify, OwnerRez, Guesty, Hostaway, Smoobu, Uplisting, Beds24, Avantio, Hostfully, iGMS, PriceLabs) with VAT reverse-charge rules, multi-currency conversion, and hidden-fee flags.",
    inputSchema: {
      type: "object",
      properties: {
        vendors: {
          type: "array",
          items: { type: "string" },
          description: "Optional vendor slugs to compare (omit or pass ['all'] for all 12 platforms).",
        },
        ...STACK_PROPERTIES,
      },
    },
  },
  {
    name: "calculate_str_vendor_tco",
    description:
      "Calculate detailed monthly and 12-month line-item TCO for a single STR PMS platform (including Hospitable Basic 1% vs Premium 7%, Smoobu Prepaid vs Flex 0.9%, or PriceLabs flat vs 1% rev-share).",
    inputSchema: {
      type: "object",
      properties: {
        vendor: { type: "string", description: "Vendor slug (hospitable, lodgify, ownerrez, guesty, hostaway, smoobu, uplisting, beds24, avantio, hostfully, igms, pricelabs)." },
        hospitableDirectMode: { type: "string", enum: ["basic", "premium"], description: "Hospitable direct mode (basic 1% or premium 7%)." },
        smoobuPlan: { type: "string", enum: ["prepaid", "flex"], description: "Smoobu plan (prepaid 0% fee or flex 0.9% fee)." },
        pricelabsMode: { type: "string", enum: ["flat", "revshare"], description: "PriceLabs pricing mode (flat or revshare)." },
        ...STACK_PROPERTIES,
      },
      required: ["vendor"],
    },
  },
  {
    name: "calculate_airbnb_host_fee_markup",
    description:
      "Calculate the exact breakeven markup multiplier (+14.79% for 15.5% standard host-only fee, +15.48% for 16% LATAM) and Cross-OTA parity pricing table across Airbnb, Booking.com, Vrbo, and Direct Booking so hosts preserve identical net payouts.",
    inputSchema: {
      type: "object",
      properties: {
        nightlyRateUsd: { type: "number", description: "Legacy split-fee nightly rate in USD. Default: 200." },
        nights: { type: "number", description: "Average stay length in nights. Default: 3." },
        cleaningFeeUsd: { type: "number", description: "Legacy cleaning fee in USD. Default: 120." },
        monthlyBookings: { type: "number", description: "Average bookings per month (for annual unadjusted loss). Default: 8." },
        regionMode: { type: "string", enum: ["standard_15_5", "latam_16"], description: "Airbnb host-only fee rate: standard_15_5 (15.5%) or latam_16 (16%)." },
        bookingComPaymentFeePct: { type: "number", description: "Booking.com payment processing fee % on top of 15% commission. Default: 1.5." },
        directPmsFeePct: { type: "number", description: "Direct booking PMS fee % (0 for OwnerRez/Smoobu Prepaid, 1 for Lodgify/Hospitable Basic). Default: 0." },
      },
    },
  },
  {
    name: "calculate_direct_booking_roi",
    description:
      "Calculate monthly/annual net savings and breakeven shifted GBV when moving reservations from OTAs (Airbnb/Vrbo/Booking.com) to a direct booking website.",
    inputSchema: {
      type: "object",
      properties: {
        monthlyShiftedGbvUsd: { type: "number", description: "Monthly gross booking value shifted from OTAs to direct bookings. Default: 5000." },
        otaWeightedFeePct: { type: "number", description: "Weighted average OTA commission %. Default: 15.5." },
        pmsDirectFeePct: { type: "number", description: "PMS direct booking commission %. Default: 0." },
        cardProcessingPct: { type: "number", description: "Stripe/card processing fee %. Default: 2.9." },
        websiteAddonMonthlyUsd: { type: "number", description: "Monthly direct website module cost USD. Default: 29." },
        pmsTotalMonthlyUsd: { type: "number", description: "Full monthly PMS stack cost USD. Default: 235.95." },
      },
    },
  },
  {
    name: "calculate_dynamic_pricing_roi",
    description:
      "Compare PriceLabs flat tiered vs. 1% revenue-share breakeven GBV alongside AirDNA Adapt, Smoobu Dynamic Pricing, and Hospitable built-in dynamic pricing plus projected revenue lift.",
    inputSchema: {
      type: "object",
      properties: {
        units: { type: "number", description: "Number of active listings. Default: 5." },
        gbvPerUnitMonthUsd: { type: "number", description: "Average monthly GBV per listing USD. Default: 3500." },
        expectedRevLiftPct: { type: "number", description: "Expected revenue lift percentage from dynamic pricing. Default: 8." },
        includeExtraAddonsPerUnitUsd: { type: "number", description: "Optional extra per-listing PriceLabs add-ons USD. Default: 0." },
      },
    },
  },
  {
    name: "list_str_vendors",
    description:
      "List all 12 audited US & EU short-term rental PMS and dynamic pricing vendors with native currency, headquarters country, and supported regions.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Optional category filter ('pms', 'dynamic_pricing', or 'all')." },
      },
    },
  },
];

export function dispatchToolCall(toolName, args = {}) {
  switch (toolName) {
    case "compare_str_pms_tco": {
      const { vendors, ...input } = args;
      return compareStrPmsTco(input, vendors);
    }
    case "calculate_str_vendor_tco": {
      const { vendor, hospitableDirectMode, smoobuPlan, pricelabsMode, ...input } = args;
      return calculateVendorTco(vendor, input, {
        hospitableDirectMode,
        smoobuPlan,
        pricelabsMode,
      });
    }
    case "calculate_airbnb_host_fee_markup":
      return calculateAirbnbHostFee(args);
    case "calculate_direct_booking_roi":
      return calculateDirectBookingRoi(args);
    case "calculate_dynamic_pricing_roi":
      return calculateDynamicPricingRoi(args);
    case "list_str_vendors":
      return listStrVendors(args.category || "all");
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}
