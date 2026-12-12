#pragma once

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdint>
#include <cstdlib>

#include "world/shop_offer.hpp"  // world::shop_day

namespace florr::world {

// Four mobs of the day (client world field 42). The stock client draws the
// cards, names and rarities itself; it has no progress field and sends no
// claim, so the host pays stars for every kill of a challenge mob.
inline constexpr std::array<std::uint8_t, 9> challenge_pool{1, 2, 3, 4, 5, 6, 7, 10, 11};

// Challenge refresh period. The host uses one hour: the cards and the countdown
// change together at the top of every hour. WORLD_CHALLENGE_BLOCK forces a block.
inline constexpr std::int64_t challenge_block_seconds = 3600;

inline std::int64_t challenge_block() {
  if (const char* forced = std::getenv("WORLD_CHALLENGE_BLOCK"); forced != nullptr)
    return std::strtoll(forced, nullptr, 10);
  const auto now = std::chrono::system_clock::now();
  const auto seconds = std::chrono::duration_cast<std::chrono::seconds>(now.time_since_epoch());
  return static_cast<std::int64_t>(seconds.count() / challenge_block_seconds);
}

inline std::array<std::uint8_t, 4> daily_challenge_mobs(std::int64_t day) {
  std::array<std::uint8_t, challenge_pool.size()> left = challenge_pool;
  std::array<std::uint8_t, 4> result{};
  std::uint64_t state = static_cast<std::uint64_t>(day) * 0x9e3779b97f4a7c15ULL + 0x51ed270b1ULL;
  const auto next = [&state] {
    state ^= state >> 12;
    state ^= state << 25;
    state ^= state >> 27;
    return state * 0x2545f4914f6cdd1dULL;
  };
  std::size_t size = left.size();
  for (auto& card : result) {
    const auto pick = static_cast<std::size_t>(next() % size);
    card = left[pick];
    left[pick] = left[--size];
  }
  return result;
}

// Stars for one kill of a challenge mob, by the mob's rarity. Tuned with the shop
// price: one petal costs about 10 Legendary, 30 Mythic, 60 Ultra or 50 Super kills:
//   Common 2, Uncommon 5, Rare 10, Legendary 10, Mythic 100, Ultra 1000, Super 10000.
// WORLD_CHALLENGE_STARS replaces the whole table with base * rarity.
inline std::int64_t challenge_kill_stars(int rarity) {
  constexpr std::array<std::int64_t, 9> table{0, 2, 5, 10, 10, 100, 1000, 10000, 20000};
  const auto index = static_cast<std::size_t>(std::clamp(rarity, 0, 8));
  if (const char* text = std::getenv("WORLD_CHALLENGE_STARS"); text != nullptr) {
    const std::int64_t base = std::max(std::strtoll(text, nullptr, 10), 0LL);
    return base * std::max(rarity, 1);
  }
  return table[index];
}

}  // namespace florr::world
