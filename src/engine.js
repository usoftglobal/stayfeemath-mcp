import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CATALOG = JSON.parse(
  readFileSync(join(__dirname, "..", "data", "str-pms-catalog.json"), "utf8")
);

export const CURRENCY_SYMBOLS = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  CAD: "CA$",
  AUD: "A$",
};

export const DEFAULT_FX_RATES = {
  USD: 1,
  EUR: 0.9259,
  GBP: 0.7874,
  CAD: 1.38,
  AUD: 1.54,
};

export const DEFAULT_STACK_INPUT = {
  units: 5,
  gbvPerUnitMonthUsd: 3500,
  airbnbSharePct: 75,
  vrboSharePct: 15,
  bookingComSharePct: 0,
  directSharePct: 10,
  billing: "annual",
  needDynamicPricing: true,
  needDirectSite: true,
  needOwnerStatements: false,
  needSms: false,
  needQuickBooks: false,
  region: "US",
  hasVatId: true,
  includeStripeGatewayFee: false,
  avgOccupancyPct: 60,
  currency: "USD",
};

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function nativeToUsd(amount, nativeCurrency, fx = DEFAULT_FX_RATES) {
  if (nativeCurrency === "USD") return amount;
  const rateFromUsd = fx[nativeCurrency];
  return rateFromUsd > 0 ? amount / rateFromUsd : amount;
}

export function convertUsdToCurrency(amountUsd, currency = "USD", fx = DEFAULT_FX_RATES) {
  if (currency === "USD") return round2(amountUsd);
  return round2(amountUsd * (fx[currency] || 1));
}

export function calculatePriceLabsFlatUsd(units) {
  const n = Math.max(1, Math.round(units));
  let total = 19.99;
  if (n > 1) total += (Math.min(n, 5) - 1) * 14.99;
  if (n > 5) total += (Math.min(n, 15) - 5) * 12.99;
  if (n > 15) total += (Math.min(n, 25) - 15) * 8.99;
  if (n > 25) total += (n - 25) * 6.99;
  return round2(total);
}

export function calculateOwnerRezBaseUsd(units) {
  const n = Math.max(1, Math.round(units));
  if (n === 1) return 40;
  let total = 40;
  for (let i = 2; i <= n; i++) {
    if (i <= 3) total += 15;
    else if (i === 4) total += 10;
    else if (i <= 9) total += 8;
    else if (i <= 19) total += 7;
    else total += 6;
  }
  return round2(total);
}

export function calculateOwnerRezHostedWebUsd(units) {
  const n = Math.max(1, Math.round(units));
  let total = 15;
  for (let i = 2; i <= n; i++) {
    if (i === 2) total += 5;
    else if (i <= 9) total += 3;
    else if (i <= 19) total += 2;
    else total += 1;
  }
  return round2(total);
}

export function calculateOwnerRezPmOrQbUsd(units) {
  const n = Math.max(1, Math.round(units));
  let total = 10;
  for (let i = 2; i <= n; i++) {
    if (i === 2) total += 5;
    else if (i <= 9) total += 3;
    else if (i <= 19) total += 2;
    else total += 1;
  }
  return round2(total);
}

function resolveVatTreatment(vendor, region, hasVatId) {
  const rule = CATALOG.vatRules[region];
  if (!rule || rule.vatRate <= 0) {
    return { rate: 0, note: rule?.note ?? "Pre-tax USD display." };
  }
  const sameCountry =
    (region === "DE" && vendor.hqCountry === "DE") ||
    (region === "ES" && vendor.hqCountry === "ES") ||
    (region === "UK" && vendor.hqCountry === "UK");

  if (sameCountry) {
    return {
      rate: rule.vatRate,
      note: `Domestic ${Math.round(rule.vatRate * 100)}% VAT billed on invoice (recoverable input tax if VAT-registered).`,
    };
  }
  if (hasVatId && rule.euReverseChargeEligible) {
    return {
      rate: 0,
      note: "0% Reverse Charge applied (valid B2B VAT ID on cross-border SaaS).",
    };
  }
  return {
    rate: rule.vatRate,
    note: `+${Math.round(rule.vatRate * 100)}% local VAT added (no B2B VAT ID).`,
  };
}

function resolveVendor(vendorOrSlug) {
  if (typeof vendorOrSlug === "object" && vendorOrSlug && vendorOrSlug.slug) {
    return vendorOrSlug;
  }
  const key = String(vendorOrSlug || "").trim().toLowerCase();
  const found = CATALOG.vendors.find(
    (v) => v.slug === key || v.name.toLowerCase() === key
  );
  if (!found) {
    const valid = CATALOG.vendors.map((v) => v.slug).join(", ");
    throw new Error(`Unknown STR vendor "${vendorOrSlug}". Valid slugs: ${valid}`);
  }
  return found;
}

export function calculateVendorTco(vendorOrSlug, rawInput = {}, options = {}) {
  const vendor = resolveVendor(vendorOrSlug);
  const input = { ...DEFAULT_STACK_INPUT, ...rawInput };
  const fx = DEFAULT_FX_RATES;
  const currency = Object.prototype.hasOwnProperty.call(CURRENCY_SYMBOLS, String(input.currency || "USD").toUpperCase())
    ? String(input.currency).toUpperCase()
    : "USD";
  const region = Object.prototype.hasOwnProperty.call(CATALOG.vatRules, String(input.region || "US").toUpperCase())
    ? String(input.region).toUpperCase()
    : "US";

  const n = Math.max(1, Math.min(200, Math.round(Number(input.units) || 5)));
  const totalGbv = n * Math.max(0, Number(input.gbvPerUnitMonthUsd) || 0);
  const directGbv = totalGbv * (Math.max(0, Math.min(100, Number(input.directSharePct) || 0)) / 100);
  const isAnnual = input.billing !== "monthly";
  const lineItems = [];

  let recommendedTier = "";
  let stickerBaseUsd = 0;
  let addonsUsd = 0;
  let dpUsd = 0;
  let pmsPctUsd = 0;
  let onboardingUsd = 0;
  let quoteRangeLabel;
  let warningFlag;
  let isEstimatedQuote = Boolean(vendor.isEstimatedQuote);

  const eurToUsd = (eur) => nativeToUsd(eur, "EUR", fx);
  const gbpToUsd = (gbp) => nativeToUsd(gbp, "GBP", fx);
  const pp = vendor.pricingParams ?? {};
  const param = (key, fallback) => {
    const val = pp[key];
    return typeof val === "number" && Number.isFinite(val) ? val : fallback;
  };

  switch (vendor.slug) {
    case "hospitable": {
      const mode = options?.hospitableDirectMode ?? "basic";
      const annualFactor = param("annualFactor", 0.88);
      if (!input.needDirectSite && !input.needOwnerStatements && n <= 2) {
        recommendedTier = isAnnual ? "Host (Annual)" : "Host (Monthly)";
        const monthlyBase =
          param("hostBaseUsd", 29) + Math.max(0, n - 1) * param("hostExtraUnitUsd", 10);
        stickerBaseUsd = isAnnual ? monthlyBase * annualFactor : monthlyBase;
      } else if (input.needOwnerStatements) {
        recommendedTier = isAnnual
          ? `Mogul (${mode === "premium" ? "Direct Premium 7%" : "Direct Basic 1%"})`
          : `Mogul Monthly (${mode === "premium" ? "Direct Premium 7%" : "Direct Basic 1%"})`;
        const monthlyBase =
          param("mogulBaseUsd", 99) + Math.max(0, n - 3) * param("mogulExtraUnitUsd", 30);
        stickerBaseUsd = isAnnual ? monthlyBase * annualFactor : monthlyBase;
      } else {
        recommendedTier = isAnnual
          ? `Pro (${mode === "premium" ? "Direct Premium 7%" : "Direct Basic 1%"})`
          : `Pro Monthly (${mode === "premium" ? "Direct Premium 7%" : "Direct Basic 1%"})`;
        const monthlyBase =
          param("proBaseUsd", 59) + Math.max(0, n - 2) * param("proExtraUnitUsd", 15);
        stickerBaseUsd = isAnnual ? monthlyBase * annualFactor : monthlyBase;
      }
      lineItems.push({
        label: `${recommendedTier} subscription (${n} listings)`,
        monthlyUsd: round2(stickerBaseUsd),
        note: "Includes built-in dynamic pricing ($0 extra)",
      });
      if (directGbv > 0 && input.needDirectSite) {
        const rate =
          mode === "premium" ? param("directPremiumPct", 0.07) : param("directBasicPct", 0.01);
        pmsPctUsd = directGbv * rate;
        lineItems.push({
          label:
            mode === "premium"
              ? "Direct Premium Host-Only fee (7% all-in)"
              : "Direct Basic host fee (1% on direct GBV)",
          monthlyUsd: round2(pmsPctUsd),
        });
      }
      break;
    }

    case "lodgify": {
      let monthlyBase = 0;
      if (input.needOwnerStatements) {
        recommendedTier = isAnnual ? "Ultimate (Annual)" : "Ultimate (Monthly)";
        monthlyBase =
          param("ultimateBaseUsd", 85) + Math.max(0, n - 1) * param("ultimateExtraUnitUsd", 20);
        stickerBaseUsd = isAnnual ? monthlyBase * param("ultimateAnnualFactor", 0.8) : monthlyBase;
      } else if (n === 1 && !input.needDirectSite) {
        recommendedTier = isAnnual ? "Basic (1-unit cap)" : "Basic Monthly";
        stickerBaseUsd = isAnnual ? param("basicAnnualUsd", 14) : param("basicMonthlyUsd", 18);
      } else if (n <= 2) {
        recommendedTier = isAnnual ? "Starter (2-unit cap)" : "Starter Monthly";
        monthlyBase =
          param("starterBaseUsd", 33) + Math.max(0, n - 1) * param("starterExtraUnitUsd", 15);
        stickerBaseUsd = isAnnual ? monthlyBase * param("starterAnnualFactor", 0.79) : monthlyBase;
      } else {
        recommendedTier = isAnnual ? "Professional (Annual)" : "Professional (Monthly)";
        monthlyBase =
          param("proBaseUsd", 58) + Math.max(0, n - 1) * param("proExtraUnitUsd", 14);
        stickerBaseUsd = isAnnual ? monthlyBase * param("proAnnualFactor", 0.81) : monthlyBase;
      }
      lineItems.push({ label: `${recommendedTier} (${n} listings)`, monthlyUsd: round2(stickerBaseUsd) });
      if (directGbv > 0) {
        pmsPctUsd = directGbv * param("directPaymentFeePct", 0.01);
        lineItems.push({
          label: "Online payment transaction fee (1% on direct GBV)",
          monthlyUsd: round2(pmsPctUsd),
        });
      }
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      if (n >= 3) warningFlag = "Starter hard-caps at 2 listings";
      break;
    }

    case "ownerrez": {
      recommendedTier = "Modular Scale (0% Commission)";
      stickerBaseUsd = calculateOwnerRezBaseUsd(n) * param("baseMultiplier", 1);
      lineItems.push({ label: `OwnerRez base PMS (${n} listings)`, monthlyUsd: round2(stickerBaseUsd) });
      if (input.needDirectSite) {
        const webUsd = calculateOwnerRezHostedWebUsd(n);
        addonsUsd += webUsd;
        lineItems.push({ label: "Hosted Website module", monthlyUsd: webUsd });
      }
      if (input.needSms) {
        const smsUsd = param("smsMonthlyUsd", 15);
        addonsUsd += smsUsd;
        lineItems.push({ label: "SMS Messaging module", monthlyUsd: smsUsd });
      }
      if (input.needQuickBooks) {
        const qbUsd = calculateOwnerRezPmOrQbUsd(n);
        addonsUsd += qbUsd;
        lineItems.push({ label: "QuickBooks Sync module", monthlyUsd: qbUsd });
      }
      if (input.needOwnerStatements) {
        const pmUsd = calculateOwnerRezPmOrQbUsd(n);
        addonsUsd += pmUsd;
        lineItems.push({ label: "Property Management module", monthlyUsd: pmUsd });
      }
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "guesty": {
      if (n <= 3) {
        isEstimatedQuote = false;
        recommendedTier = isAnnual ? "Guesty Lite (Annual)" : "Guesty Lite (Monthly)";
        stickerBaseUsd =
          n * (isAnnual ? param("liteAnnualUnitUsd", 20) : param("liteMonthlyUnitUsd", 29));
        lineItems.push({ label: `${recommendedTier} (${n} listings)`, monthlyUsd: round2(stickerBaseUsd) });
      } else {
        isEstimatedQuote = true;
        recommendedTier = "Guesty Pro (Est. Quote)";
        const perUnitMid = n >= 20 ? param("pro20PlusMidUsd", 45) : param("proMidUsd", 50);
        const perUnitLow = n >= 20 ? param("pro20PlusLowUsd", 35) : param("proLowUsd", 40);
        const perUnitHigh = n >= 20 ? param("pro20PlusHighUsd", 60) : param("proHighUsd", 72);
        stickerBaseUsd = n * perUnitMid;
        onboardingUsd = n >= 20 ? param("onboarding20PlusUsd", 1200) : param("onboardingUsd", 900);
        quoteRangeLabel = `$${n * perUnitLow}–$${n * perUnitHigh}/mo + $300–$1,500 setup`;
        warningFlag = "4th-listing Lite->Pro cliff (3.8x–5.2x jump)";
        lineItems.push({
          label: `Guesty Pro midpoint estimate ($${perUnitMid}/unit x ${n})`,
          monthlyUsd: round2(stickerBaseUsd),
        });
        lineItems.push({
          label: `Onboarding fee amortized ($${onboardingUsd} / 12 mo)`,
          monthlyUsd: round2(onboardingUsd / 12),
        });
      }
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs / PriceOptimizer add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "hostaway": {
      isEstimatedQuote = true;
      recommendedTier = "Pro Custom Quote (Est.)";
      const perUnitMid =
        n >= 50
          ? param("tier50PlusMidUsd", 20)
          : n >= 15
            ? param("tier15PlusMidUsd", 25)
            : param("tierBaseMidUsd", 35);
      const perUnitLow = n >= 50 ? 15 : n >= 15 ? 20 : 25;
      const perUnitHigh = n >= 50 ? 25 : n >= 15 ? 35 : 50;
      const effUnits = Math.max(vendor.minUnits || 2, n);
      stickerBaseUsd = effUnits * perUnitMid;
      onboardingUsd = param("onboardingUsd", 500);
      quoteRangeLabel = `$${effUnits * perUnitLow}–$${effUnits * perUnitHigh}/mo + $${onboardingUsd} setup`;
      if (n < (vendor.minUnits || 2)) warningFlag = "1-listing hosts are waitlisted (2+ units min)";
      lineItems.push({
        label: `Hostaway midpoint estimate ($${perUnitMid}/unit x ${effUnits})`,
        monthlyUsd: round2(stickerBaseUsd),
      });
      lineItems.push({
        label: `Standard onboarding amortized ($${onboardingUsd} / 12 mo)`,
        monthlyUsd: round2(onboardingUsd / 12),
      });
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "smoobu": {
      const plan = options?.smoobuPlan ?? "prepaid";
      if (plan === "flex") {
        recommendedTier = "Professional Flex (0.9% Trap)";
        const eurBase =
          param("flexBaseEur", 29) + Math.max(0, n - 1) * param("extraUnitEur", 12);
        stickerBaseUsd = eurToUsd(eurBase);
        pmsPctUsd = totalGbv * param("flexCommissionPct", 0.009);
        warningFlag = "0.9% gross booking fee beats Prepaid above €667/mo GBV";
        lineItems.push({ label: `Smoobu Flex base (€${eurBase.toFixed(0)}/mo)`, monthlyUsd: round2(stickerBaseUsd) });
        lineItems.push({ label: "Flex 0.9% booking commission", monthlyUsd: round2(pmsPctUsd) });
      } else {
        recommendedTier = isAnnual ? "Pro Prepaid Annual (0% Fee)" : "Pro Prepaid Monthly (0% Fee)";
        const rawEur =
          param("prepaidBaseEur", 35) + Math.max(0, n - 1) * param("extraUnitEur", 12);
        const eurBase = isAnnual ? rawEur * param("annualFactor", 0.9) : rawEur;
        stickerBaseUsd = eurToUsd(eurBase);
        lineItems.push({ label: `${recommendedTier} (€${eurBase.toFixed(2)}/mo)`, monthlyUsd: round2(stickerBaseUsd) });
      }
      if (input.needDynamicPricing) {
        const dpPerUnitEur = param("dpPerUnitEur", 12.99);
        dpUsd = round2(eurToUsd(n * dpPerUnitEur));
        lineItems.push({ label: `Smoobu Dynamic Pricing (€${dpPerUnitEur} x ${n})`, monthlyUsd: dpUsd });
      }
      break;
    }

    case "uplisting": {
      let gbpBase = 0;
      if (n <= 4) {
        recommendedTier = "Independent (1–4 units)";
        gbpBase =
          n === 1
            ? param("indep1Gbp", 40)
            : n === 2
              ? param("indep2Gbp", 52)
              : n === 3
                ? param("indep3Gbp", 62)
                : param("indep4Gbp", 72);
      } else if (n <= 15) {
        const opPerUnit = param("operatorUnitGbp", 16);
        const opMin = param("operatorMinGbp", 90);
        recommendedTier = `Operator (£${opPerUnit}/unit, £${opMin} min)`;
        gbpBase = Math.max(opMin, n * opPerUnit);
        if (n * opPerUnit < opMin) warningFlag = `£${opMin}/mo Operator minimum floor applies`;
      } else {
        const mgrPerUnit = param("managerUnitGbp", 13);
        const mgrMin = param("managerMinGbp", 208);
        recommendedTier = `Manager (£${mgrPerUnit}/unit, £${mgrMin} min)`;
        gbpBase = Math.max(mgrMin, n * mgrPerUnit);
      }
      stickerBaseUsd = gbpToUsd(gbpBase);
      lineItems.push({ label: `${recommendedTier} (£${gbpBase.toFixed(0)}/mo)`, monthlyUsd: round2(stickerBaseUsd) });
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "beds24": {
      recommendedTier = "Modular EUR (Base + Rooms + 3 OTAs)";
      const otaConnections = 3;
      const eurBase =
        param("baseEur", 14.9) +
        n * param("perRoomEur", 3.0) +
        n * otaConnections * param("perOtaChannelEur", 0.55);
      stickerBaseUsd = eurToUsd(eurBase);
      lineItems.push({
        label: `Beds24 base + ${n} units + 3 OTA channels (€${eurBase.toFixed(2)}/mo)`,
        monthlyUsd: round2(stickerBaseUsd),
      });
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "avantio": {
      isEstimatedQuote = true;
      const floorEur = param("agencyFloorEur", 295);
      const unitEur = param("perUnitEur", 14.5);
      recommendedTier = `Agency VRMS (€${floorEur}/mo Floor)`;
      const eurBase = Math.max(floorEur, n * unitEur);
      stickerBaseUsd = eurToUsd(eurBase);
      quoteRangeLabel = `€${eurBase.toFixed(0)}/mo + custom setup`;
      if (n < 15) warningFlag = `€${floorEur}/mo agency floor = €${(floorEur / n).toFixed(0)}/unit at ${n} listings`;
      lineItems.push({ label: `Avantio VRMS (€${eurBase.toFixed(0)}/mo, 0% fee)`, monthlyUsd: round2(stickerBaseUsd) });
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "hostfully": {
      const proMonthly = Math.max(param("proMinUsd", 125), n * param("proUnitUsd", 25));
      const growthMonthly = Math.max(param("growthMinUsd", 100), n * param("growthUnitUsd", 18));
      const growthFee = directGbv * param("growthDirectFeePct", 0.0185);
      const usePro = input.needOwnerStatements || growthMonthly + growthFee >= proMonthly;
      if (usePro) {
        recommendedTier = "Pro (0% Direct Surcharge)";
        stickerBaseUsd = proMonthly;
        lineItems.push({ label: `Hostfully Pro (${n} listings)`, monthlyUsd: round2(stickerBaseUsd) });
      } else {
        recommendedTier = "Growth (1.85% Direct Stack)";
        stickerBaseUsd = growthMonthly;
        pmsPctUsd = growthFee;
        warningFlag = "Growth stacks 1% gateway + 0.85% direct fee (1.85%)";
        lineItems.push({ label: `Hostfully Growth (${n} listings)`, monthlyUsd: round2(stickerBaseUsd) });
        if (pmsPctUsd > 0) {
          lineItems.push({ label: "Growth 1.85% payment + direct fee", monthlyUsd: round2(pmsPctUsd) });
        }
      }
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "igms": {
      const occ = Math.max(5, Math.min(100, Number(input.avgOccupancyPct ?? 60)));
      const bookedNightsPerUnit = Math.round(30 * (occ / 100));
      const flexTotal = n * Math.max(param("flexMinUnitUsd", 20), bookedNightsPerUnit * 1);
      const proTotal =
        n === 1
          ? isAnnual
            ? param("pro1AnnualUsd", 38)
            : param("pro1MonthlyUsd", 69.6)
          : n * (isAnnual ? param("proAnnualUnitUsd", 14) : param("proMonthlyUnitUsd", 20));
      const useFlex = flexTotal < proTotal && !input.needOwnerStatements;
      if (useFlex) {
        recommendedTier = `Flex ($1/booked night, ~${bookedNightsPerUnit} nights/mo)`;
        stickerBaseUsd = flexTotal;
      } else {
        recommendedTier = input.needOwnerStatements
          ? "Pro+ (Owner Statements)"
          : isAnnual
            ? "Pro (Annual)"
            : "Pro (Monthly)";
        stickerBaseUsd = input.needOwnerStatements
          ? n === 1
            ? param("proPlus1Usd", 75.9)
            : n * param("proPlusUnitUsd", 18)
          : proTotal;
      }
      lineItems.push({ label: `${recommendedTier} (${n} listings)`, monthlyUsd: round2(stickerBaseUsd) });
      if (input.needDynamicPricing) {
        dpUsd = calculatePriceLabsFlatUsd(n);
        lineItems.push({ label: "PriceLabs Dynamic Pricing add-on", monthlyUsd: dpUsd });
      }
      break;
    }

    case "pricelabs": {
      const mode = options?.pricelabsMode ?? "flat";
      const flatUsd = calculatePriceLabsFlatUsd(n);
      const revUsd = round2(totalGbv * param("revSharePct", 0.01));
      if (mode === "revshare") {
        recommendedTier = "1% Revenue Share Plan";
        stickerBaseUsd = revUsd;
      } else {
        recommendedTier = "Flat Tiered Dynamic Pricing";
        stickerBaseUsd = flatUsd;
      }
      lineItems.push({
        label: `${recommendedTier} (${n} listings)`,
        monthlyUsd: round2(stickerBaseUsd),
        note: `1% rev-share would cost $${revUsd.toFixed(2)}/mo at this GBV`,
      });
      break;
    }

    default: {
      recommendedTier = "Standard";
      stickerBaseUsd = n * param("perUnitUsd", 25);
      lineItems.push({ label: "Base subscription", monthlyUsd: stickerBaseUsd });
    }
  }

  let gatewayFeeUsd = 0;
  const isHospitablePremium =
    vendor.slug === "hospitable" && options?.hospitableDirectMode === "premium";
  if (
    input.includeStripeGatewayFee &&
    directGbv > 0 &&
    vendor.category === "pms" &&
    !isHospitablePremium
  ) {
    const estDirectBookings = Math.max(1, Math.round(directGbv / 650));
    gatewayFeeUsd =
      directGbv * CATALOG.otaRules.stripeCardPct +
      estDirectBookings * CATALOG.otaRules.stripeCardFixedUsd;
    lineItems.push({
      label: "Stripe card processing (2.9% + $0.30/booking)",
      monthlyUsd: round2(gatewayFeeUsd),
    });
  }

  const onboardingAmortizedUsd = onboardingUsd / 12;
  const netMonthlyYear1Usd =
    stickerBaseUsd + addonsUsd + dpUsd + pmsPctUsd + gatewayFeeUsd + onboardingAmortizedUsd;
  const netMonthlyYear2PlusUsd =
    stickerBaseUsd + addonsUsd + dpUsd + pmsPctUsd + gatewayFeeUsd;

  const vat = resolveVatTreatment(vendor, region, Boolean(input.hasVatId));
  const vatMonthlyUsd = netMonthlyYear1Usd * vat.rate;
  const effectiveMonthlyYear1Usd = netMonthlyYear1Usd + vatMonthlyUsd;
  const effectiveMonthlyYear2PlusUsd = netMonthlyYear2PlusUsd * (1 + vat.rate);
  const total12MonthUsd = effectiveMonthlyYear1Usd * 12;
  const hiddenFeeMultiplier = stickerBaseUsd > 0 ? effectiveMonthlyYear1Usd / stickerBaseUsd : 1;

  return {
    vendorSlug: vendor.slug,
    vendorName: vendor.name,
    category: vendor.category,
    hqCountry: vendor.hqCountry,
    nativeCurrency: vendor.nativeCurrency,
    recommendedTier,
    isEstimatedQuote,
    quoteRangeLabel: quoteRangeLabel ?? null,
    stickerBaseMonthlyUsd: round2(stickerBaseUsd),
    addonsMonthlyUsd: round2(addonsUsd),
    dynamicPricingMonthlyUsd: round2(dpUsd),
    pmsCommissionMonthlyUsd: round2(pmsPctUsd),
    gatewayFeeMonthlyUsd: round2(gatewayFeeUsd),
    onboardingOneTimeUsd: round2(onboardingUsd),
    onboardingAmortizedMonthlyUsd: round2(onboardingAmortizedUsd),
    netMonthlyYear1Usd: round2(netMonthlyYear1Usd),
    netMonthlyYear2PlusUsd: round2(netMonthlyYear2PlusUsd),
    vatRateApplied: vat.rate,
    vatMonthlyUsd: round2(vatMonthlyUsd),
    vatNote: vat.note,
    effectiveMonthlyYear1Usd: round2(effectiveMonthlyYear1Usd),
    effectiveMonthlyYear2PlusUsd: round2(effectiveMonthlyYear2PlusUsd),
    total12MonthUsd: round2(total12MonthUsd),
    displayCurrency: currency,
    effectiveMonthlyYear1Display: convertUsdToCurrency(effectiveMonthlyYear1Usd, currency, fx),
    total12MonthDisplay: convertUsdToCurrency(total12MonthUsd, currency, fx),
    hiddenFeeMultiplier: round2(hiddenFeeMultiplier),
    warningFlag: warningFlag ?? null,
    lineItems,
    sourceUrl: `https://stayfeemath.com/vendors/${vendor.slug}`,
  };
}

export function compareStrPmsTco(rawInput = {}, vendorSlugs = null) {
  const input = { ...DEFAULT_STACK_INPUT, ...rawInput };
  const selected =
    Array.isArray(vendorSlugs) && vendorSlugs.length > 0 && !vendorSlugs.includes("all")
      ? vendorSlugs.map((slug) => resolveVendor(slug))
      : CATALOG.vendors;

  const ranked = selected
    .map((v) => calculateVendorTco(v, input))
    .sort((a, b) => a.effectiveMonthlyYear1Usd - b.effectiveMonthlyYear1Usd);

  const lowest12Mo = ranked[0]?.total12MonthUsd ?? 0;

  return {
    updatedAt: CATALOG.updatedAt,
    input,
    count: ranked.length,
    rankings: ranked.map((r, idx) => ({
      rank: idx + 1,
      ...r,
      delta12MonthVsLowestUsd: round2(r.total12MonthUsd - lowest12Mo),
    })),
    sourceUrl: "https://stayfeemath.com/compare",
  };
}

export function calculateAirbnbHostFee({
  nightlyRateUsd = 200,
  nights = 3,
  cleaningFeeUsd = 120,
  monthlyBookings = 8,
  regionMode = "standard_15_5",
  bookingComPaymentFeePct = 1.5,
  directPmsFeePct = 0,
} = {}) {
  const hostOnlyRate = regionMode === "latam_16" ? 0.16 : 0.155;
  const legacyRate = 0.03;
  const safeNights = Math.max(1, Math.round(Number(nights) || 3));
  const nightly = Math.max(1, Number(nightlyRateUsd) || 200);
  const cleaning = Math.max(0, Number(cleaningFeeUsd) || 0);
  const bookings = Math.max(1, Math.round(Number(monthlyBookings) || 8));

  const legacyGross = nightly * safeNights + cleaning;
  const legacyNet = legacyGross * (1 - legacyRate);
  const unadjustedNewNet = legacyGross * (1 - hostOnlyRate);
  const lossPerBooking = legacyNet - unadjustedNewNet;
  const netDropPct = ((unadjustedNewNet - legacyNet) / legacyNet) * 100;

  const multiplier = (1 - legacyRate) / (1 - hostOnlyRate);
  const markupPct = (multiplier - 1) * 100;

  const newNightly = nightly * multiplier;
  const newCleaning = cleaning * multiplier;
  const newGross = newNightly * safeNights + newCleaning;
  const newHostFee = newGross * hostOnlyRate;
  const verifiedNet = newGross - newHostFee;

  const bdcPayPct = Math.max(0, Number(bookingComPaymentFeePct) || 0);
  const dirPmsPct = Math.max(0, Number(directPmsFeePct) || 0);
  const bdcRate = 0.15 + bdcPayPct / 100;
  const vrboRate = 0.12;
  const directRate = dirPmsPct / 100 + 0.029;

  const buildParityRow = (channel, feeStructure, feeRate) => {
    const reqGross = legacyNet / (1 - feeRate);
    const ratio = legacyGross > 0 ? reqGross / legacyGross : 1;
    return {
      channel,
      feeStructure,
      totalFeePct: round2(feeRate * 100),
      requiredGrossUsd: round2(reqGross),
      requiredNightlyUsd: round2(nightly * ratio),
      requiredCleaningUsd: round2(cleaning * ratio),
      hostNetPayoutUsd: round2(legacyNet),
    };
  };

  return {
    hostOnlyRate,
    legacyGrossUsd: round2(legacyGross),
    legacyNetPayoutUsd: round2(legacyNet),
    unadjustedNewNetPayoutUsd: round2(unadjustedNewNet),
    unadjustedLossPerBookingUsd: round2(lossPerBooking),
    unadjustedAnnualLossUsd: round2(lossPerBooking * bookings * 12),
    unadjustedNetDropPct: round2(netDropPct),
    breakevenMarkupMultiplier: Number(multiplier.toFixed(6)),
    breakevenMarkupPct: round2(markupPct),
    newNightlyRateUsd: round2(newNightly),
    newCleaningFeeUsd: round2(newCleaning),
    newGrossListingTotalUsd: round2(newGross),
    newHostFeeUsd: round2(newHostFee),
    verifiedNewNetPayoutUsd: round2(verifiedNet),
    crossOtaParity: [
      buildParityRow("Airbnb (PMS Host-Only)", `${(hostOnlyRate * 100).toFixed(1)}% host fee`, hostOnlyRate),
      buildParityRow("Booking.com", `15% commission + ${bdcPayPct.toFixed(1)}% payments`, bdcRate),
      buildParityRow("Vrbo (2026 Commission)", "12% host commission", vrboRate),
      buildParityRow("Direct Booking Website", `${dirPmsPct.toFixed(1)}% PMS + 2.9% Stripe`, directRate),
    ],
    sourceUrl: "https://stayfeemath.com/calculators/airbnb-host-fee",
  };
}

export function calculateDirectBookingRoi({
  monthlyShiftedGbvUsd = 5000,
  otaWeightedFeePct = 15.5,
  pmsDirectFeePct = 0,
  cardProcessingPct = 2.9,
  websiteAddonMonthlyUsd = 29,
  pmsTotalMonthlyUsd = 235.95,
} = {}) {
  const shift = Math.max(0, Number(monthlyShiftedGbvUsd) || 0);
  const otaRate = Math.max(0, Number(otaWeightedFeePct) || 0) / 100;
  const dirRate =
    (Math.max(0, Number(pmsDirectFeePct) || 0) + Math.max(0, Number(cardProcessingPct) || 0)) / 100;
  const spread = otaRate - dirRate;
  const otaSaved = shift * otaRate;
  const dirCost = shift * dirRate;
  const websiteAddon = Math.max(0, Number(websiteAddonMonthlyUsd) || 0);
  const totalPmsMonthly = Math.max(0, Number(pmsTotalMonthlyUsd) || 0);
  const grossSavingsMonthly = shift * spread;
  const netMonthly = grossSavingsMonthly - websiteAddon;
  const breakeven = spread > 0 ? websiteAddon / spread : 0;
  const fullPmsMonthly = Math.max(totalPmsMonthly, websiteAddon);

  return {
    otaFeeSavedMonthlyUsd: round2(otaSaved),
    directProcessingCostMonthlyUsd: round2(dirCost),
    netSavingsMonthlyUsd: round2(netMonthly),
    netSavingsAnnualUsd: round2(netMonthly * 12),
    breakevenShiftedGbvUsd: round2(breakeven),
    netAfterEntirePmsAnnualUsd: round2((grossSavingsMonthly - fullPmsMonthly) * 12),
    spreadPct: round2(spread * 100),
    sourceUrl: "https://stayfeemath.com/calculators/direct-booking-roi",
  };
}

export function calculateDynamicPricingRoi({
  units = 5,
  gbvPerUnitMonthUsd = 3500,
  expectedRevLiftPct = 8,
  includeExtraAddonsPerUnitUsd = 0,
} = {}) {
  const n = Math.max(1, Math.round(Number(units) || 1));
  const totalGbv = n * Math.max(0, Number(gbvPerUnitMonthUsd) || 0);
  const flatBase = calculatePriceLabsFlatUsd(n);
  const flatTotal = round2(flatBase + n * Math.max(0, Number(includeExtraAddonsPerUnitUsd) || 0));
  const revShare = round2(totalGbv * 0.01);
  const breakevenTotal = round2(flatTotal / 0.01);
  const airdnaAdapt = round2(n * 20);
  const smoobuDp = round2(nativeToUsd(n * 12.99, "EUR", DEFAULT_FX_RATES));
  const liftUsd = round2(totalGbv * (Math.max(0, Number(expectedRevLiftPct) || 0) / 100));
  const chosenPriceLabs = Math.min(flatTotal, revShare > 0 ? revShare : flatTotal);

  return {
    totalMonthlyGbvUsd: round2(totalGbv),
    pricelabsFlatMonthlyUsd: flatTotal,
    pricelabsRevShareMonthlyUsd: revShare,
    pricelabsFlatWins: flatTotal <= revShare,
    pricelabsBreakevenGbvTotalUsd: breakevenTotal,
    pricelabsBreakevenGbvPerUnitUsd: round2(breakevenTotal / n),
    airdnaAdaptMonthlyUsd: airdnaAdapt,
    smoobuDpMonthlyUsd: smoobuDp,
    hospitableBuiltInMonthlyUsd: 0,
    estimatedMonthlyRevLiftUsd: liftUsd,
    netMonthlyGainWithPriceLabsUsd: round2(liftUsd - chosenPriceLabs),
    netAnnualGainWithPriceLabsUsd: round2((liftUsd - chosenPriceLabs) * 12),
    sourceUrl: "https://stayfeemath.com/calculators/dynamic-pricing-roi",
  };
}

export function listStrVendors(categoryFilter = "all") {
  const cat = String(categoryFilter || "all").toLowerCase();
  const vendors = CATALOG.vendors
    .filter((v) => cat === "all" || v.category === cat)
    .map((v) => ({
      slug: v.slug,
      name: v.name,
      category: v.category,
      hqCountry: v.hqCountry,
      nativeCurrency: v.nativeCurrency,
      minUnits: v.minUnits ?? 1,
      isEstimatedQuote: Boolean(v.isEstimatedQuote),
      builtInDynamicPricing: Boolean(v.builtInDynamicPricing),
      url: `https://stayfeemath.com/vendors/${v.slug}`,
    }));

  return {
    updatedAt: CATALOG.updatedAt,
    count: vendors.length,
    supportedRegions: Object.keys(CATALOG.vatRules),
    supportedCurrencies: Object.keys(CURRENCY_SYMBOLS),
    vendors,
    sourceUrl: "https://stayfeemath.com/vendors",
  };
}
