// Shop price override for the local client shell.
//
// The stock client computes a shop price as
//   price = premium[type] * rarityMultiplier[rarity] * discountFactor
// (function 2092 of client.wasm). It has no field for a price from the server.
// This script writes the two tables the function reads, so the number on the
// card is the number the host charges:
//   rarityMultiplier[*] = 1        -> the rarity stops changing the price
//   premium[type]       = price / discountFactor
// The tables live in linear memory at fixed addresses of build 52618cae.
(() => {
  const PREMIUM = 0x573930; // f32 table, 20-byte record, two records per petal id
  const RECORD = 20;
  // The client indexes this table with 2 * petal id (id 2 -> record 4).
  const PREMIUM_STRIDE = 2 * RECORD;
  const MULTIPLIER = 0x6c770; // f64 table, indexed by rarity (0..7)
  const MULTIPLIER_COUNT = 8;
  // The client truncates the price to an integer and then applies the discount
  // level with integer math (x*9/10, x*4/5, x>>1). Invert that here, so the
  // drawn number is exactly the requested one.
  function baseFor(price, level) {
    if (level === 1) return Math.ceil((price * 10) / 9);
    if (level === 2) return Math.ceil((price * 5) / 4);
    if (level === 3) return price * 2 + (price % 2);
    return price;
  }

  async function apply() {
    const module = globalThis.Module;
    if (!module || !module.HEAPU8) return;
    let offers;
    try {
      const response = await fetch('/world/admin/shop', { cache: 'no-store' });
      if (!response.ok) return;
      offers = (await response.json()).offers;
    } catch {
      return;
    }
    if (!Array.isArray(offers)) return;
    const heap = module.HEAPU8;
    if (heap.length < PREMIUM + 119 * PREMIUM_STRIDE + RECORD) return;
    const f32 = new Float32Array(heap.buffer);
    const f64 = new Float64Array(heap.buffer);
    for (let rarity = 0; rarity < MULTIPLIER_COUNT; ++rarity)
      f64[(MULTIPLIER + rarity * 8) >> 3] = 1;
    for (const offer of offers) {
      const price = Number(offer.price) || 0;
      const type = Number(offer.type) || 0;
      if (type <= 0 || type >= 119 || price <= 0) continue;
      const level = Math.min(Number(offer.discount) || 0, 3);
      // A tiny lift keeps the truncation on the intended integer.
      const base = baseFor(price, level);
      f32[(PREMIUM + type * PREMIUM_STRIDE) >> 2] = base + 0.001;
    }
  }

  setInterval(apply, 1000);
  globalThis.addEventListener('load', apply);
  apply();
})();
