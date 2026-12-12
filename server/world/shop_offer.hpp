#pragma once

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <string>

#include "world/shop_prices.hpp"

namespace florr::world {

// One offer of the Shop tab (client profile tag 10, variant 1). The stock client
// stores three bytes per slot: petal type, rarity and the discount level. It does
// not accept a price, so `price` is server-side only: it is what the host charges
// and what the local client override (web/shop-price.js) writes on screen.
struct ShopOffer {
  std::uint8_t type{};
  std::uint8_t rarity{};
  std::uint8_t discount{};
  std::int64_t price{};  // 0 = the stock formula below
};

inline constexpr std::size_t shop_offer_count = 10;

// Shop price: one price per rarity times the discount factor (1, 0.9, 0.8, 0.5).
// The price and the kill reward are tuned together: a petal costs about 10
// Legendary, 30 Mythic, 60 Ultra or 50 Super kills of the same rarity.
inline std::int64_t shop_formula_price(std::uint32_t type, int rarity, std::uint32_t discount) {
  constexpr std::array<double, 10> multiplier{0.0, 0.0, 0.0, 0.0, 100.0, 3000.0, 60000.0, 500000.0,
                                              0.0, 0.0};
  constexpr std::array<double, 4> discount_factor{1.0, 0.9, 0.8, 0.5};
  if (type == 0 || type >= petal_premium_price.size() || rarity < 0 || rarity >= 10) return 0;
  const auto level = std::min<std::size_t>(discount, discount_factor.size() - 1);
  return static_cast<std::int64_t>(std::llround(multiplier[rarity] * discount_factor[level]));
}

// Rotation number of the shop. The stock shop changes every twenty hours.
// WORLD_SHOP_DAY forces a rotation for tests.
inline std::int64_t shop_day() {
  if (const char* forced = std::getenv("WORLD_SHOP_DAY"); forced != nullptr)
    return std::strtoll(forced, nullptr, 10);
  const auto now = std::chrono::system_clock::now();
  const auto seconds = std::chrono::duration_cast<std::chrono::seconds>(now.time_since_epoch());
  return static_cast<std::int64_t>(seconds.count() / 72000);
}

// Price factor of the daily shop. 1 keeps the stock formula, so the number on
// the card is the stock one; WORLD_SHOP_PRICE_SCALE tunes the whole shop.
inline double shop_price_scale() {
  const char* text = std::getenv("WORLD_SHOP_PRICE_SCALE");
  if (text == nullptr) return 1.0;
  const double value = std::strtod(text, nullptr);
  return value > 0.0 ? value : 1.0;
}

// One offer of the day. Same day gives the same offers on every host restart.
inline std::array<ShopOffer, shop_offer_count> daily_shop_offers(std::int64_t day) {
  std::array<ShopOffer, shop_offer_count> offers{};
  std::uint64_t state = static_cast<std::uint64_t>(day) * 0x9e3779b97f4a7c15ULL + 0x2545f4914f6cdd1dULL;
  const auto next = [&state] {
    state ^= state >> 12;
    state ^= state << 25;
    state ^= state >> 27;
    return state * 0x2545f4914f6cdd1dULL;
  };
  // The stock shop carries two Legendary, three Mythic, three Ultra and two
  // Super petals (rarity ids 4..7; price = premiumPrice * 20 / 400 / 12000 /
  // 600000). Sellable petals are those with a premium price.
  constexpr std::array<std::uint8_t, 10> rarities{4, 4, 5, 5, 5, 6, 6, 6, 7, 7};
  std::array<std::uint8_t, 118> pool{};
  std::size_t size = 0;
  for (std::uint32_t type = 1; type < petal_premium_price.size(); ++type)
    if (petal_premium_price[type] > 0.0) pool[size++] = static_cast<std::uint8_t>(type);
  for (std::size_t slot = 0; slot < offers.size() && size > 0; ++slot) {
    const std::size_t pick = static_cast<std::size_t>(next() % size);
    ShopOffer& offer = offers[slot];
    offer.type = pool[pick];
    // Remove the picked petal so a rotation never offers the same petal twice.
    pool[pick] = pool[--size];
    offer.rarity = rarities[slot];
    const auto discount = static_cast<int>(next() % 100);
    offer.discount = discount < 70 ? 0 : discount < 85 ? 1 : discount < 95 ? 2 : 3;
    const double scale = shop_price_scale();
    const double raw = static_cast<double>(shop_formula_price(offer.type, offer.rarity, offer.discount)) * scale;
    offer.price = std::max<std::int64_t>(5, static_cast<std::int64_t>(std::llround(raw / 5.0)) * 5);
  }
  return offers;
}

// Shop stand: WORLD_SHOP_TEST="type:rarity:discount[:price],..." fills the ten
// slots. Missing fields default to 0. An explicit price overrides the formula and
// is the number the host charges and shows. Without the stand the shop rotates
// once per UTC day.
inline std::array<ShopOffer, shop_offer_count> shop_offers() {
  std::array<ShopOffer, shop_offer_count> offers{};
  const char* spec = std::getenv("WORLD_SHOP_TEST");
  if (spec == nullptr) return daily_shop_offers(shop_day());
  const std::string text(spec);
  const auto clamp = [](long value, long low, long high) {
    return static_cast<std::uint8_t>(std::min(std::max(value, low), high));
  };
  std::size_t slot = 0;
  std::size_t start = 0;
  while (start <= text.size() && slot < offers.size()) {
    auto stop = text.find(',', start);
    if (stop == std::string::npos) stop = text.size();
    const std::string item = text.substr(start, stop - start);
    long parts[4] = {0, 0, 0, 0};
    std::size_t count = 0;
    std::size_t from = 0;
    while (count < 4 && from <= item.size()) {
      auto colon = item.find(':', from);
      if (colon == std::string::npos) colon = item.size();
      parts[count++] = std::strtol(item.substr(from, colon - from).c_str(), nullptr, 10);
      from = colon + 1;
    }
    ShopOffer& offer = offers[slot++];
    offer.type = clamp(parts[0], 0, 118);
    offer.rarity = clamp(parts[1], 0, 9);
    offer.discount = clamp(parts[2], 0, 127);
    offer.price = std::max(parts[3], 0L);
    start = stop + 1;
  }
  return offers;
}

// Price the host charges for one offer, and the number the local client shows.
inline std::int64_t shop_offer_price(const ShopOffer& offer) {
  if (offer.price > 0) return offer.price;
  return shop_formula_price(offer.type, offer.rarity, offer.discount);
}

}  // namespace florr::world
