#pragma once

#include "world/catalog_types.hpp"

#include <array>

namespace florr::world {

// Common..Super Target Dummy wire radii / common radius 25. See
// docs/protocol/evidence/target-dummy-radii.json. Species' common radii remain
// local catalog values; sharing these measured ratios is a simulation policy.
inline constexpr std::array<double, 8> recorded_radius_multipliers{1.0, 1.2, 1.5, 1.9,
                                                                   3.0, 5.0, 8.0, 13.0};

// Eternal/Unique were never observed in recordings. Per game design they are
// the SAME size as each other and larger than Super (13x), continuing the
// measured acceleration. Value is a tunable extrapolation, not a measurement.
inline constexpr double eternal_unique_radius_multiplier = 20.0;

// Only the middle of a mob body collides with walls. A Super boss is thirteen
// times a common mob, so a full-body wall test makes it unable to stand or move
// in most rooms. The core is a quarter of the body, at least 24 px; damage and
// contact still use the full body radius.
inline constexpr double mob_core_radius_ratio = 0.25;
inline constexpr double mob_core_radius_minimum = 24.0;

[[nodiscard]] inline double mob_core_radius(double body_radius) {
  return body_radius <= 0.0 ? mob_core_radius_minimum
                            : body_radius * mob_core_radius_ratio > mob_core_radius_minimum
                                  ? body_radius * mob_core_radius_ratio
                                  : mob_core_radius_minimum;
}

[[nodiscard]] inline double radius_for_rarity(double common_radius, Rarity rarity) {
  const auto tier = client_rarity(rarity);
  if (tier < recorded_radius_multipliers.size()) {
    return common_radius * recorded_radius_multipliers[tier];
  }
  return common_radius * eternal_unique_radius_multiplier;
}

// Ant-Hell records Ultra allied Soldier Ants at radius 40 and Beetles at 80.
// Desert: 199 Legendary allied Sandstorms have radii72.3195..107.7472,
// matching the wild Common50..75 range times Legendary3 and summon0.48.
[[nodiscard]] inline double summoned_mob_radius_scale(Mob kind) {
  if (kind == Mob::ant_soldier || kind == Mob::beetle) return 0.25;
  return kind == Mob::sandstorm ? 0.48 : 1.0;
}

}  // namespace florr::world
