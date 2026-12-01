/*
 * Патерн «Стратегія» (Strategy) для розрахунку знижки на оренду.
 *
 * Учасники:
 *   Strategy  — об'єкт зі спільним інтерфейсом { name, percent, applies(days), apply(base) };
 *   конкретні стратегії — NO_DISCOUNT, SHORT_RENT (15%), LONG_RENT (25%);
 *   Context   — PriceCalculator: обирає стратегію за кількістю діб і викликає її.
 *
 * Щоб додати нове правило знижки, достатньо створити ще одну стратегію
 * і додати її до списку — код розрахунку суми змінювати не потрібно.
 */
(function (root) {
  // Фабрика стратегій: усі вони мають однаковий інтерфейс.
  function createStrategy(name, percent, minDays) {
    return {
      name: name,
      percent: percent,
      minDays: minDays,
      applies: function (days) {
        return days >= minDays;
      },
      apply: function (base) {
        return Math.round((base * (100 - percent)) / 100);
      },
    };
  }

  const NO_DISCOUNT = createStrategy("Без знижки", 0, 1);
  const SHORT_RENT = createStrategy("Знижка за 3+ доби", 15, 3);
  const LONG_RENT = createStrategy("Знижка за 7+ діб", 25, 7);

  // Від більшої знижки до меншої: перша підходяща стратегія переможе.
  const DEFAULT_STRATEGIES = [LONG_RENT, SHORT_RENT, NO_DISCOUNT];

  class PriceCalculator {
    constructor(strategies) {
      this.strategies = strategies || DEFAULT_STRATEGIES;
    }

    choose(days) {
      return this.strategies.find((s) => s.applies(days)) || NO_DISCOUNT;
    }

    // S = Round(C · n · (100 − d) / 100)
    calculate(pricePerDay, days) {
      if (!(pricePerDay > 0) || !(days >= 1)) {
        throw new Error("Ціна за добу й кількість діб мають бути додатними.");
      }
      const strategy = this.choose(days);
      return {
        days: days,
        percent: strategy.percent,
        strategy: strategy.name,
        total: strategy.apply(pricePerDay * days),
      };
    }
  }

  const api = {
    createStrategy: createStrategy,
    PriceCalculator: PriceCalculator,
    NO_DISCOUNT: NO_DISCOUNT,
    SHORT_RENT: SHORT_RENT,
    LONG_RENT: LONG_RENT,
    DEFAULT_STRATEGIES: DEFAULT_STRATEGIES,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.Pricing = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
